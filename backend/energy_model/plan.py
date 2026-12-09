"""ביקוש שאינו חשמל, תמהיל הדלקים וכללי תכנון התרחישים (פורט של src/model/carriers.ts ו-scenarioPlan.ts)."""

from __future__ import annotations

import math
from collections.abc import Callable

from .core import (
    INF,
    POWER_STEP,
    SECONDS_PER_YEAR,
    js_round,
    linear_share,
    round_power,
    round_up_power,
    year_range,
)
from .data import BASE_YEAR, plan_presets
from .demand import apply_measures, series_at
from .supply import compute_supply, interpolate_capacity

#: מקורות הדלק, מלמטה למעלה בערימה.
FUEL_KEYS = ("importClean", "hydrogenImport", "importFossil")
#: מקורות החשמל שהכללים קובעים, מלמטה למעלה.
PLAN_RULE_KEYS = ("solar", "solarRooftop", "solarAgro", "importElectricity", "geothermal", "fusion")
GAS_KEY = "gas"
GAS_DIRECT_KEY = "gasDirect"


def is_rule_key(key: str) -> bool:
    """האם קבוצת פרמטרים היא כלל של מקור חשמל."""
    return key in PLAN_RULE_KEYS


# ── ביקוש שאינו חשמל ─────────────────────────────────────────────────────


def project_non_electric(demand: dict, demand_points: list[dict]) -> list[dict]:
    """{year, sector, fuelsTWh, gasTWh}: בסיס בצמיחה שנתית, פחות הדלק שהחשמול מחליף (לא מתחת לאפס)."""
    elec = {f"{p['sector']}|{p['year']}": p["energy"] for p in demand_points}
    out = []
    b, h = demand["baseYear"], demand["horizonYear"]
    for s in demand["sectors"]:
        ne = s.get("nonElectric")
        if not ne:
            continue
        e0 = elec.get(f"{s['key']}|{b}", 0.0)
        for year in range(b, h + 1):
            grow = math.pow(1 + ne["growthRate"], year - b)
            if s.get("series"):
                # A yearly series already holds the electrification: no offset, the rate is an extra adjustment.
                out.append(
                    {
                        "year": year,
                        "sector": s["key"],
                        "fuels": series_at(s["series"], year, "fuels") * grow,
                        "gas": series_at(s["series"], year, "gas") * grow,
                    }
                )
                continue
            displaced = (ne.get("electrifyOffset") or 0) * max(0.0, elec.get(f"{s['key']}|{year}", 0.0) - e0)
            out.append(
                {
                    "year": year,
                    "sector": s["key"],
                    "fuels": max(0.0, ne["fuels"] * grow - displaced),
                    "gas": ne["gas"] * grow,
                }
            )
    return out


def has_non_electric(s: dict) -> bool:
    """האם למגזר יש ביקוש שאינו חשמל."""
    ne = s.get("nonElectric")
    return bool(ne) and (ne["fuels"] > 0 or ne["gas"] > 0)


def measure_non_electric(
    demand: dict, points: list[dict], years: list[int], include: Callable[[str], bool] = lambda _k: True
) -> dict:
    """{fuels, gas}: הביקוש שאינו חשמל של המגזרים שעוברים את include, אחרי ההפחתות."""
    fuels: dict[int, float] = {}
    gas: dict[int, float] = {}
    for p in points:
        if not include(p["sector"]):
            continue
        fuels[p["year"]] = fuels.get(p["year"], 0.0) + p["fuels"]
        gas[p["year"]] = gas.get(p["year"], 0.0) + p["gas"]

    def measure(m: dict[int, float]) -> list[dict]:
        return apply_measures(
            [{"year": y, "energy": m.get(y, 0.0), "peak": 0.0} for y in years],
            demand.get("measures"),
            demand["baseYear"],
            demand["horizonYear"],
        )

    return {"fuels": measure(fuels), "gas": measure(gas)}


def fuel_shares(year: int, params: dict, horizon_year: int) -> dict:
    """תמהיל הדלקים בשנה: נקיים ומימן עולים לינארית עד sharePct באופק; הפוסיליים משלימים."""

    def part(p: dict) -> float:
        return 0.0 if year < p["start"] else p["share"] * linear_share(year, p["start"], horizon_year)

    clean = part(params["cleanFuels"])
    hydrogen = part(params["hydrogen"])
    total = clean + hydrogen
    if total > 1:
        clean /= total
        hydrogen /= total
    return {"importClean": clean, "hydrogenImport": hydrogen, "importFossil": max(0.0, 1 - clean - hydrogen)}


def fuel_supply_points(fuels: list[dict], params: dict, horizon_year: int) -> list[dict]:
    """מקורות הדלק לפי תמהיל השנה, בצורת נקודות היצע (gw ו-firmGW תמיד 0)."""
    out = []
    for f in fuels:
        shares = fuel_shares(f["year"], params, horizon_year)
        for source in FUEL_KEYS:
            out.append(
                {
                    "year": f["year"],
                    "source": source,
                    "power": 0.0,
                    "energy": f["energy"] * shares[source],
                    "firmPower": 0.0,
                }
            )
    return out


# ── Build-out rules ──────────────────────────────────────────────────────

#: The fuel bands whose rule is a share of the fuel demand (fraction units), not a capacity.
FUEL_RULE_KEYS = ("importClean", "hydrogenImport")


def _smooth(x: float) -> float:
    return 0.0 if x <= 0 else 1.0 if x >= 1 else x * x * (3 - 2 * x)


def rule_capacity(rule: dict, year: int) -> float:
    """What a rule-mode rule has built by the end of `year` (W, or a fraction), without the existing fleet."""
    if rule["mode"] != "rule" or year < rule["start"]:
        return 0.0
    built = rule["initial"]
    for t in range(int(rule["start"]), int(year) + 1):
        ramp = _smooth((t - rule["start"] + 1) / rule["rampYears"]) if rule["rampYears"] > 0 else 1
        built += rule["rate"] * ramp
    total = rule.get("total")
    return built if total is None else min(built, total)


def _rule(start: int, initial: float, rate: float, ramp_years: float, total: float | None = None) -> dict:
    """A rule with its keys in schema order (the saved files are compared byte for byte with the TypeScript ones)."""
    out = {"mode": "rule", "start": start, "initial": initial, "rate": rate, "rampYears": ramp_years}
    if total is not None:
        out["total"] = total
    return out


def _residual_rule() -> dict:
    return {"mode": "residual", "start": 0, "initial": 0, "rate": 0, "rampYears": 0}


def rules_from_plan_params(p: dict, base_year: int, horizon_year: int) -> dict:
    """The rules a `planParams` stands for, by source key (twin of rulesFromPlanParams)."""

    def share(q: dict) -> dict:
        # share · linearShare(year, start, horizon): 0 in the start year, then equal steps up to `share` at the horizon.
        if horizon_year <= q["start"]:
            return _rule(q["start"], q["share"], 0, 0, q["share"])
        return _rule(q["start"] + 1, 0, q["share"] / (horizon_year - q["start"]), 0, q["share"])

    imp = p["importElectricity"]
    import_rate = imp["step"] / imp["stepYears"]
    return {
        "solar": _rule(base_year + 1, 0, p["solar"]["slope"], 0),
        "solarRooftop": _rule(p["solarRooftop"]["start"], 0, p["solarRooftop"]["slope"], 0),
        "solarAgro": _rule(p["solarAgro"]["start"], 0, p["solarAgro"]["slope"], 0),
        "importElectricity": _rule(imp["start"], imp["step"] - import_rate, import_rate, 0, imp["steps"] * imp["step"]),
        "geothermal": _rule(p["geothermal"]["start"], 0, p["geothermal"]["rate"], p["geothermal"]["rampYears"]),
        "fusion": _rule(p["fusion"]["start"], 0, p["fusion"]["rate"], p["fusion"]["rampYears"]),
        "importClean": share(p["cleanFuels"]),
        "hydrogenImport": share(p["hydrogen"]),
        "gas": _residual_rule(),
        "importFossil": _residual_rule(),
    }


def plan_params_from_rules(sources: list[dict]) -> dict | None:
    """The inverse of `rules_from_plan_params`; None when a rule is missing (twin of planParamsFromRules)."""
    by_key = {s["key"]: s.get("rule") for s in sources}

    def rule(key: str) -> dict | None:
        r = by_key.get(key)
        # A detached rule (points mode) keeps its fields, so it still stands for its group.
        return r if r and r["mode"] != "residual" else None

    names = (*PLAN_RULE_KEYS, *FUEL_RULE_KEYS)
    rules = {k: rule(k) for k in names}
    if any(r is None for r in rules.values()):
        return None
    solar_src = next(s for s in sources if s["key"] == "solar")
    base_year = min(c["year"] for c in solar_src["capacity"])
    imp = rules["importElectricity"]
    step = imp["initial"] + imp["rate"]

    def share(r: dict) -> dict:
        start = r["start"] - 1 if r["rate"] > 0 or r["initial"] == 0 else r["start"]
        return {"start": start, "share": r.get("total") or 0}

    return {
        "solar": {
            "base": interpolate_capacity(solar_src["capacity"], base_year),
            "slope": rules["solar"]["rate"],
        },
        "solarRooftop": {"start": rules["solarRooftop"]["start"], "slope": rules["solarRooftop"]["rate"]},
        "solarAgro": {"start": rules["solarAgro"]["start"], "slope": rules["solarAgro"]["rate"]},
        "importElectricity": {
            "start": imp["start"],
            "step": step,
            "stepYears": max(1, int(js_round(step / imp["rate"]))) if imp["rate"] > 0 else 5,
            "steps": max(1, int(js_round((imp.get("total") if imp.get("total") is not None else step) / step)))
            if step > 0
            else 1,
        },
        "geothermal": {k: rules["geothermal"][k] for k in ("start", "rate", "rampYears")},
        "fusion": {k: rules["fusion"][k] for k in ("start", "rate", "rampYears")},
        "cleanFuels": share(rules["importClean"]),
        "hydrogen": share(rules["hydrogenImport"]),
    }


def scenario_years(s: dict) -> tuple[int, int]:
    """A supply scenario's first year and its horizon (at least 2050), from its capacity points."""
    years = [c["year"] for x in s["sources"] for c in x["capacity"]]
    return (min(years) if years else BASE_YEAR), max([2050, *years])


def with_plan_params(s: dict, params: dict) -> dict:
    """The scenario with the rules `params` stand for written onto its sources."""
    rules = rules_from_plan_params(params, *scenario_years(s))
    return {**s, "sources": [{**x, "rule": rules[x["key"]]} if x["key"] in rules else x for x in s["sources"]]}


def upgrade_legacy_plan_params(s: dict) -> dict:
    """A scenario with a legacy `planParams` gets per-source rules from it and loses it (twin of upgradeSupply)."""
    if not s.get("planParams"):
        return s
    rest = {k: v for k, v in s.items() if k != "planParams"}
    return with_plan_params(rest, s["planParams"])


def plan_params_of(s: dict) -> dict:
    """The plan rules of a supply scenario as `planParams`: a legacy one wins, else from the sources' rules."""
    return s.get("planParams") or plan_params_from_rules(s["sources"]) or plan_presets()[s.get("preset") or "declared"]


def _with_curve(s: dict, key: str, capacity: list[dict]) -> dict:
    return {
        **s,
        "sources": [{**x, "capacity": capacity, "enabled": True} if x["key"] == key else x for x in s["sources"]],
    }


def _cap_of(s: dict, key: str) -> float:
    src = next((x for x in s["sources"] if x["key"] == key), None)
    cap = src.get("maxPower") if src else None
    return INF if cap is None else cap


def _builds_capacity(src: dict | None) -> bool:
    """Whether a source is a power channel in rule mode (the fuel bands' rules are shares, not capacity)."""
    return bool(src and src.get("rule") and src["rule"]["mode"] == "rule" and src["key"] not in FUEL_RULE_KEYS)


def rule_curve_of(s: dict, key: str, base: int, horizon: int) -> list[dict]:
    """One point a year: the source's fleet (its capacity in the base year) plus its rule's build, rounded, capped."""
    src = next((x for x in s["sources"] if x["key"] == key), None)
    if not _builds_capacity(src):
        return src["capacity"] if src else []
    fleet = interpolate_capacity(src["capacity"], base)
    cap = _cap_of(s, key)
    return [
        {"year": y, "power": min(round_power(fleet + rule_capacity(src["rule"], y)), cap)}
        for y in year_range(base, horizon)
    ]


def fill_gas(scenario: dict, totals: list[dict], history_until: int | None = None) -> tuple[dict, list[dict]]:
    """The gas fills what the other sources leave; with a `maxBuildRate` it may not rise faster after the history years.

    Returns (scenario, shortfall): `shortfall` lists {year, power} for the years the gas cannot cover: the rate leaves
    them below their need, or the gas has a capacity factor / credit of 0 and the year has an energy / peak gap that no
    capacity of it could close (that term is left out of the need instead of being divided by a tiny floor, which used
    to give millions of GW). For the zero cases `power` is the gap in the other term's unit at a reference of 1
    (energy gap per year-second, peak gap as is): a lower bound, never an inflated capacity.
    A twin of fillGas (backward pass for early build, forward cap, falls free).
    """
    gas = next((s for s in scenario["sources"] if s["key"] == GAS_KEY), None)
    if not gas or not totals:
        return scenario, []
    years = [t["year"] for t in totals]
    others = compute_supply({**scenario, "sources": [s for s in scenario["sources"] if s["key"] != GAS_KEY]}, years)
    by_year: dict[int, dict] = {}
    for p in others:
        v = by_year.setdefault(p["year"], {"energy": 0.0, "firm": 0.0})
        v["energy"] += p["energy"]
        v["firm"] += p["firmPower"]
    need = []
    blocked = []  # per year: the gap (W) of a term the gas cannot serve at all (0 = none)
    can_energy, can_peak = gas["capacityFactor"] > 0, gas["capacityCredit"] > 0
    for t in totals:
        o = by_year.get(t["year"], {"energy": 0.0, "firm": 0.0})
        energy_gap = max(0.0, t["energy"] - o["energy"])
        peak_gap = max(0.0, t["peak"] - o["firm"])
        blocked.append(
            round_up_power(max(0.0 if can_energy else energy_gap / SECONDS_PER_YEAR, 0.0 if can_peak else peak_gap))
        )
        need.append(
            round_up_power(
                max(
                    energy_gap / (gas["capacityFactor"] * SECONDS_PER_YEAR) if can_energy else 0.0,
                    peak_gap / gas["capacityCredit"] if can_peak else 0.0,
                )
            )
        )
    power = list(need)
    rate_short: list[dict] = []
    if gas.get("maxBuildRate") is not None:
        rate = math.floor(gas["maxBuildRate"] / POWER_STEP + 1e-6) * POWER_STEP
        last = -INF if history_until is None else history_until
        locked = max(1, sum(1 for y in years if y <= last))
        for i in range(len(need) - 2, locked - 1, -1):
            power[i] = max(need[i], power[i + 1] - rate)
        for i in range(locked, len(need)):
            cap = power[i - 1] + rate
            if power[i] > cap:
                power[i] = cap
            if need[i] > power[i]:
                rate_short.append({"year": years[i], "power": need[i] - power[i]})
    # One entry per year: the build-rate gap and the unservable term, whichever is larger.
    gap = {x["year"]: x["power"] for x in rate_short}
    for year, b in zip(years, blocked, strict=True):
        if b > 0:
            gap[year] = max(gap.get(year, 0.0), b)
    shortfall = [{"year": y, "power": gap[y]} for y in years if y in gap]
    curve = [{"year": y, "power": power[i]} for i, y in enumerate(years)]
    return _with_curve(scenario, GAS_KEY, curve), shortfall


def refill_gas(scenario: dict, totals: list[dict], history_until: int | None = None) -> dict:
    """`fill_gas` without the shortfall."""
    return fill_gas(scenario, totals, history_until)[0]


def apply_rule(scenario: dict, key: str, totals: list[dict], history_until: int | None = None) -> dict:
    """Applies one power channel's rule (fleet + rule, up to its maxPower) and refills the gas."""
    if not totals or not _builds_capacity(next((x for x in scenario["sources"] if x["key"] == key), None)):
        return scenario
    base, horizon = totals[0]["year"], totals[-1]["year"]
    return refill_gas(_with_curve(scenario, key, rule_curve_of(scenario, key, base, horizon)), totals, history_until)


def apply_rules(scenario: dict, totals: list[dict], history_until: int | None = None) -> dict:
    """Applies every power channel's rule and then fills with gas (building the ready-made scenarios)."""
    if not totals:
        return scenario
    base, horizon = totals[0]["year"], totals[-1]["year"]
    s = scenario
    for src in scenario["sources"]:
        if _builds_capacity(src):
            s = _with_curve(s, src["key"], rule_curve_of(scenario, src["key"], base, horizon))
    return refill_gas(s, totals, history_until)


def rule_matches(scenario: dict, key: str, base_year: int, horizon_year: int) -> bool:
    """Whether a source's curve still equals its rule's (within 0.01 GW), or was edited by hand."""
    src = next((s for s in scenario["sources"] if s["key"] == key), None)
    if not _builds_capacity(src):
        return True
    if not src["enabled"]:
        return False
    fleet = interpolate_capacity(src["capacity"], base_year)
    cap = _cap_of(scenario, key)
    return all(
        abs(interpolate_capacity(src["capacity"], y) - min(cap, fleet + rule_capacity(src["rule"], y)))
        <= 1.1 * POWER_STEP
        for y in year_range(base_year, horizon_year)
    )


def plan_supply(
    scenario: dict, params: dict, years: list[int], electric: list[dict], fuels: list[dict], horizon_year: int
) -> dict:
    """אספקת טאב תכנון התרחישים: מקורות הכללים, שאר המקורות, הגז אחרון; כל אחד עד הביקוש שנשאר."""
    enabled = [s for s in scenario["sources"] if s["enabled"]]

    def rank(k: str) -> int:
        return PLAN_RULE_KEYS.index(k) if is_rule_key(k) else 1000 if k == GAS_KEY else 100

    # מיון לפי (דרגה, מיקום מקורי): אותו סדר כמו ב-TypeScript.
    keys = [s for _r, _i, s in sorted((rank(s["key"]), i, s["key"]) for i, s in enumerate(enabled))]
    raw = {f"{p['source']}|{p['year']}": p for p in compute_supply(scenario, years)}
    elec_by_year = {t["year"]: t for t in electric}
    fuel_by_year = {f["year"]: f for f in fuels}
    out = {"electricKeys": keys, "electric": [], "fuels": []}
    for year in years:
        d = elec_by_year.get(year, {"energy": 0.0, "peak": 0.0})
        twh_left = d["energy"]
        peak_left = d["peak"]
        for key in keys:
            p = raw.get(f"{key}|{year}", {"year": year, "source": key, "power": 0.0, "energy": 0.0, "firmPower": 0.0})
            twh = min(p["energy"], max(0.0, twh_left))
            firm = min(p["firmPower"], max(0.0, peak_left))
            twh_left -= twh
            peak_left -= firm
            out["electric"].append({"year": year, "source": key, "power": p["power"], "energy": twh, "firmPower": firm})
        f = fuel_by_year.get(year, {"fuels": 0.0, "gas": 0.0})
        out["fuels"].extend(fuel_supply_points([{"year": year, "energy": f["fuels"]}], params, horizon_year))
        out["fuels"].append(
            {"year": year, "source": GAS_DIRECT_KEY, "power": 0.0, "energy": f["gas"], "firmPower": 0.0}
        )
    return out
