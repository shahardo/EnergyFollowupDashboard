"""בונה מודל tz-osemosys מהנתונים של הדשבורד בלבד: תרחיש ביקוש, תרחיש היצע ו-energySystem.json.

אין מודל חיצוני ואין שכבת תוספות: כל סחורה וטכנולוגיה נגזרת מהקבצים של src/data.
- ביקוש: כל מגזר או תת-מגזר (catalog.json) הוא סחורת ביקוש, באנרגיה שימושית: החשמל, הדלקים והגז נטו של המגזר
  (אחרי ההתייעלות והחיסכון), כל אחד כפול היעילות של טכנולוגיית השימוש שלו (energySystem.endUse לפי kind).
  ב-kind "fixed" כל נשא מוחזק בערך של הדשבורד; באחרים המודל בוחר את התמהיל, מהצי של שנת הבסיס.
- היצע: כל מקור של התרחיש הוא טכנולוגיה אחת עם הנתונים הכלכליים שלו (capitalCost, fixedCost, variableCost,
  operatingLife, efficiency + inputFuel, emissionFactor, earliestYear, profile). הצי הקיים (residual) = ההספק בשנת
  הבסיס, קבוע עד retireYear. מקור כבוי לא נבנה. run_mode: free = הזול ביותר; capped = גם maxPower; follow = עקומת
  ההספק של הדשבורד היא מינימום.
- דלקים: יבוא (fuelImports) במחיר ל-J; הנשא Fuels של טכנולוגיות השימוש מגיע מתערובת (fuelBlends) עם פליטות
  הבעירה שלה.
- המערכת: שיעור היוון, מרווח עתודה (ההספק הזמין: הספק × capacityCredit), קנס פליטות.

יחידות: הקבצים ב-SI; המודל מקבל PJ (פעילות), GW (הספק) ומיליוני $ (עלות), כדי שהבעיה תהיה מאוזנת מספרית.
ההמרה נעשית כאן ובפתרון (solve.py) בלבד.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from ..core import linear_share
from ..data import PLAN_BASE_YEAR, catalog, read_json
from ..demand import project_sub_sectors, sub_fuel_share
from ..lcoe import carbon_price_at, flat_carbon, fuel_price_at
from ..plan import project_non_electric
from ..supply import compute_demand_series, source_capacity
from ..units import J_PER_M3_GAS, SECONDS_PER_YEAR

RunMode = Literal["free", "capped", "follow"]

#: J in a PJ.
J_PER_PJ = 1e15
#: W in a GW.
W_PER_GW = 1e9
#: $ in a million $.
USD_PER_MUSD = 1e6
#: kg in a million tonnes.
KG_PER_MT = 1e9
#: PJ that one GW produces in a full year (capacity_activity_unit_ratio of every technology).
PJ_PER_GW_YEAR = SECONDS_PER_YEAR * W_PER_GW / J_PER_PJ
#: Capital / fixed cost: $/W → million $ per GW.
CAPEX_FACTOR = W_PER_GW / USD_PER_MUSD
#: Variable cost: $/J → million $ per PJ.
VAR_FACTOR = J_PER_PJ / USD_PER_MUSD
#: Emission factor: kg/J → million tonnes per PJ.
EMISSION_FACTOR = J_PER_PJ / KG_PER_MT
#: "No limit" ceiling (GW or PJ) for the years after earliestYear.
UNBOUNDED = 1e6
#: The carriers of the end-use technologies, and the commodity each consumes.
CARRIERS = {"electricity": "Electricity", "fuels": "Fuels", "gas": "NaturalGas"}
CARRIER_TAG = {"electricity": "ELEC", "fuels": "FUEL", "gas": "GAS"}
#: The imported commodity that the gas limits of a run (`gasAnnualMax`, `gasTotalMax`) apply to: the domestic /
#: pipeline natural gas, burnt for power and used directly (LNG is a separate, unlimited import).
GAS_COMMODITY = "NaturalGas"


@lru_cache
def energy_system() -> dict:
    """energySystem.json."""
    return read_json("energySystem.json")


def effective_system(
    overrides: dict | None = None, base_year: int = PLAN_BASE_YEAR, horizon_year: int | None = None
) -> dict:
    """The system assumptions of a run: the sample values of energySystem.json with the request's overrides on top.

    {discountRate, reserveMargin, carbonPrice: {points} ($/kg; the sample `emissionPenalty` as a flat path from
    `base_year`), fuelPrices: {commodity: $/J} in the base year, fuelPaths: {commodity: {points}} ($/J) for the fuels
    whose horizon-year price (`fuelPricesEnd`) differs: linear from the base-year price to `horizon_year`,
    gasAnnualMax: m³ of natural gas per year or None, gasTotalMax: m³ over the whole model period (base year on) or
    None; None = no limit, emissionTarget: the net CO2 of the horizon year as a fraction of the base year's, or None,
    cdrPrice: {points} ($ per kg removed; the sample `cdr.price` as a flat path from `base_year`)}. One
    function for the model, its saved parameters and the export, so a run, its parameters and the exported YAML agree.
    Fuel prices of commodities that aren't imported are ignored.
    """
    es = energy_system()
    o = overrides or {}
    prices = {f["commodity"]: f["price"] for f in es["fuelImports"]}
    prices.update({k: v for k, v in (o.get("fuelPrices") or {}).items() if k in prices})
    carbon = o.get("carbonPrice") or flat_carbon(es.get("emissionPenalty") or 0.0, base_year)
    paths = {}
    for k, end in (o.get("fuelPricesEnd") or {}).items():
        if k in prices and horizon_year is not None and horizon_year > base_year and end != prices[k]:
            paths[k] = {"points": [{"year": base_year, "price": prices[k]}, {"year": horizon_year, "price": end}]}
    return {
        "discountRate": o["discountRate"] if o.get("discountRate") is not None else es["discountRate"],
        "reserveMargin": o["reserveMargin"] if o.get("reserveMargin") is not None else es["reserveMargin"],
        "carbonPrice": carbon,
        "fuelPrices": prices,
        "fuelPaths": paths,
        "gasAnnualMax": o.get("gasAnnualMax"),
        "gasTotalMax": o.get("gasTotalMax"),
        "emissionTarget": o.get("emissionTarget"),
        "cdrPrice": o["cdrPrice"]
        if (o.get("cdrPrice") or {}).get("points")
        else flat_carbon(es["cdr"]["price"], base_year),
    }


def carbon_penalty(system: dict, years: list[int]) -> dict[str, float]:
    """The CO2 penalty per model year in M$/Mt (= $/t) from the carbon price path ($/kg); empty if 0 throughout."""
    path = system["carbonPrice"]
    out = {str(y): carbon_price_at(path, y) * KG_PER_MT / USD_PER_MUSD for y in years}
    return out if any(out.values()) else {}


#: Name prefix of the emissions-target constraints (one per year).
TARGET_PREFIX = "EMTARGET_"
#: The technology that removes CO2 (carbon dioxide removal): one unit of activity removes 1 Mt, at `cdr.price` per unit.
CDR_TECH = "CDR"
#: The impact CDR "emits" (Mt removed, ratio 1 per unit of activity): a second impact beside CO2, so that the carbon
#: penalty never applies to it. See `_cdr`.
CDR_IMPACT = "CDR"


def cdr_price_at(system: dict, year: int) -> float:
    """The CDR price ($ per kg removed) in `year`: the path's linear interpolation, its first price before the first
    point (removal is never free) and its last price after the last."""
    points = system["cdrPrice"]["points"]
    return points[0]["price"] if year < points[0]["year"] else carbon_price_at(system["cdrPrice"], year)


def cdr_wanted(system: dict) -> bool:
    """Whether the model has the CDR technology: only when the run has an emissions target (removal counts against the
    target, not against the carbon charge, so it would never be used otherwise)."""
    return system["emissionTarget"] is not None


def cdr_cost(system: dict, years: list[int]) -> dict[str, float]:
    """The cost of removing one Mt of CO2 in each model year, in M$ (= $/t), from the `cdrPrice` path ($/kg)."""
    return {str(y): cdr_price_at(system, y) * KG_PER_MT / USD_PER_MUSD for y in years}


def _cdr(years: list[int], system: dict) -> dict:
    """The CDR technology: each unit of activity removes 1 Mt of CO2 and costs `opex_variable` M$ (the year's price per
    tonne), no capacity cost and no limit. The removal is recorded as the technology's emission of the `CDR` impact (the
    only way tz-osemosys gives a technology with no input or output an activity), a second impact that has no penalty:
    the target constraint (`add_emission_target`) subtracts it from the CO2, a carbon price is never paid out for it
    (that would make removal an unlimited profit as soon as the carbon price passed its cost)."""
    mode = _mode({}, {}, cost=cdr_cost(system, years))
    mode["emission_activity_ratio"] = {CDR_IMPACT: 1.0}
    return {"id": CDR_TECH, "capacity_activity_unit_ratio": 1.0, "operating_modes": [mode]}


def _without_comments(d: dict) -> dict:
    """The dict without its comment keys (`$comment`...)."""
    return {k: v for k, v in d.items() if not k.startswith("$")}


def model_years(demand: dict) -> list[int]:
    """שנות המודל: משנת הבסיס עד האופק של תרחיש הביקוש."""
    return list(range(demand["baseYear"], demand["horizonYear"] + 1))


def _year_split() -> dict[str, float]:
    return _without_comments(energy_system()["timeslices"])


def _shape(profile: dict | None) -> dict[str, float]:
    """צורה על פני פרקי הזמן, בממוצע משוקלל 1 (בלי צורה: 1 בכולם)."""
    split = _year_split()
    if not profile:
        return dict.fromkeys(split, 1.0)
    p = _without_comments(profile)
    mean = sum(p[ts] * f for ts, f in split.items())
    return {ts: p[ts] / mean for ts in split}


def _measure_factor(demand: dict, year: int) -> float:
    """(1 − e)(1 − s) של התרחיש בשנה: אותו מקדם לחשמל ולדלקים (applyMeasures)."""
    m = demand.get("measures") or {"efficiency": 0, "saving": 0}
    r = linear_share(year, demand["baseYear"], demand["horizonYear"])
    return (1 - m["efficiency"] * r) * (1 - m["saving"] * r)


def sector_commodities() -> dict[str, dict]:
    """{sector or sub-sector key: {commodity, kind, sector}} (`sector` = the top-level sector's key)."""
    out = {}
    for s in catalog()["sectors"]:
        if s.get("commodity"):
            out[s["key"]] = {"commodity": s["commodity"], "kind": s["kind"], "sector": s["key"]}
        for sub in s.get("subSectors") or []:
            out[sub["key"]] = {"commodity": sub["commodity"], "kind": sub.get("kind", s["kind"]), "sector": s["key"]}
    return out


def request_warnings(demand: dict, supply: dict) -> list[str]:
    """What the model builder silently leaves out: demand sectors / sub-sectors and supply sources that the catalogue
    does not know (an old or hand-edited file). The run still goes ahead; the caller reports these to the user."""
    known_sectors = set(sector_commodities()) | {s["key"] for s in catalog()["sectors"]}
    known_sources = {s["key"] for s in catalog()["sources"]}
    out = []
    for sec in demand.get("sectors", []):
        if sec["key"] not in known_sectors:
            out.append(f"demand sector {sec['key']!r} is not in the catalogue: it is not in the model")
        for sub in sec.get("subSectors") or []:
            if sub["key"] not in known_sectors:
                out.append(f"demand sub-sector {sub['key']!r} is not in the catalogue: it is not in the model")
    for src in supply.get("sources", []):
        if src["key"] not in known_sources:
            out.append(f"supply source {src['key']!r} is not in the catalogue: it is not in the model")
    return out


def end_use_spec(kind: str, carrier: str, override: dict | None = None) -> dict:
    """The end-use technology of a kind and carrier (energySystem.json), with the demand sector's own values on top."""
    spec = _without_comments(energy_system()["endUse"][kind][carrier])
    return {**spec, **_without_comments((override or {}).get(carrier) or {})}


def end_use_overrides(demand: dict) -> dict[str, dict | None]:
    """{demand commodity: the `endUse` overrides of its sector in the demand scenario (None = the kind's defaults)}."""
    own = {s["key"]: s.get("endUse") for s in demand["sectors"]}
    return {v["commodity"]: own.get(v["sector"]) for v in sector_commodities().values()}


def final_energy(demand: dict) -> dict[str, dict]:
    """{סחורה: {kind, electricity|fuels|gas: {שנה: J}}}: האנרגיה הסופית נטו של כל מגזר לפי נשא."""
    ds = compute_demand_series(demand)
    sectors = sector_commodities()
    ne = {(p["sector"], p["year"]): p for p in project_non_electric(demand, ds["demandPoints"])}
    out: dict[str, dict] = {}

    def add(key: str, year: int, carrier: str, energy: float) -> None:
        info = sectors.get(key)
        if not info:
            return  # מגזר שלא מוכר לקטלוג (נוסף בקובץ): אין לו סחורה במודל
        c = out.setdefault(
            info["commodity"],
            {"kind": info["kind"], "endUse": overrides.get(info["commodity"]), **{k: {} for k in CARRIERS}},
        )
        c[carrier][year] = c[carrier].get(year, 0.0) + energy * _measure_factor(demand, year)

    overrides = end_use_overrides(demand)
    subs = {s["key"]: s for s in demand["sectors"] if s.get("subSectors")}
    for p in ds["demandPoints"]:
        n = ne.get((p["sector"], p["year"]))
        if p["sector"] in subs:
            for sub in subs[p["sector"]]["subSectors"]:
                if n:
                    sector = subs[p["sector"]]
                    add(sub["key"], p["year"], "fuels", n["fuels"] * sub_fuel_share(sector, sub, p["year"], "fuels"))
                    add(sub["key"], p["year"], "gas", n["gas"] * sub_fuel_share(sector, sub, p["year"], "gas"))
            continue
        add(p["sector"], p["year"], "electricity", p["energy"])
        if n:
            add(p["sector"], p["year"], "fuels", n["fuels"])
            add(p["sector"], p["year"], "gas", n["gas"])
    for p in project_sub_sectors(demand):
        add(p["subSector"], p["year"], "electricity", p["energy"])
    return out


def _yearly(values: dict[int, float], years: list[int], scale: float = 1.0) -> dict[str, float]:
    """ערך לכל שנת מודל (0 לשנה בלי ערך)."""
    return {str(y): float(values.get(y, 0.0)) * scale for y in years}


def _flat(value: float, years: list[int]) -> dict[str, float]:
    return {str(y): float(value) for y in years}


def _from_year(start: int | None, years: list[int]) -> dict[str, float] | None:
    """0 לפני start, ובלי גבול ממנו."""
    if start is None or start <= years[0]:
        return None
    return {str(y): 0.0 if y < start else UNBOUNDED for y in years}


def _no_build_before(start: int | None, years: list[int], cap: float = UNBOUNDED) -> dict[str, float]:
    """capacity_additional_max (GW/yr): none in the base year (the existing fleet) nor before start, `cap` after."""
    first = max(years[0] + 1, start or 0)
    return {str(y): 0.0 if y < first else cap for y in years}


def history_until() -> int:
    """The last year held at the dashboard's values (`energySystem.historyUntil`); the model optimises after it."""
    return int(energy_system().get("historyUntil") or 0)


#: Sources whose maximum potential is a ceiling in every run mode, not only in `capped`.
LIMITED_IN_EVERY_MODE = frozenset({"importElectricity"})

#: Sources whose yearly output may rise by at most the energy of one year's maximum build (see `limit_output_ramp`).
RAMPED_OUTPUT = frozenset({"importElectricity"})


def max_annual_build(src: dict) -> float:
    """The most new capacity of a source per year (GW): its own `maxBuildRate`, else `energySystem.maxAnnualBuild`."""
    value = src.get("maxBuildRate")
    if value is None:
        caps = energy_system().get("maxAnnualBuild") or {}
        value = caps.get(src["key"], caps.get("default"))
    return UNBOUNDED if value is None else value / W_PER_GW


def _mode(inputs: dict, outputs: dict, cost: float | dict = 0.0, co2: float = 0.0) -> dict:
    m: dict = {"id": "STANDARD"}
    if cost:
        m["opex_variable"] = cost
    if inputs:
        m["input_activity_ratio"] = inputs
    if outputs:
        m["output_activity_ratio"] = outputs
    if co2:
        m["emission_activity_ratio"] = {"CO2": co2}
    return m


def _economics(x: dict) -> dict:
    """עלות הון, עלות קבועה ואורך חיים ביחידות המודל."""
    out: dict = {}
    if x.get("capitalCost"):
        out["capex"] = x["capitalCost"] * CAPEX_FACTOR
    if x.get("fixedCost"):
        out["opex_fixed"] = x["fixedCost"] * CAPEX_FACTOR
    if x.get("operatingLife"):
        out["operating_life"] = int(x["operatingLife"])
    return out


def _end_use(final: dict[str, dict], years: list[int]) -> tuple[list[dict], dict[str, dict]]:
    """טכנולוגיות השימוש לכל סחורת ביקוש, והביקוש השימושי (PJ) של כל סחורה."""
    es = energy_system()
    gas_ef = es["gasEmissionFactor"]
    base = years[0]
    history = history_until()
    techs, demands = [], {}
    for commodity, c in final.items():
        kind = es["endUse"][c["kind"]]
        useful = dict.fromkeys(years, 0.0)
        for carrier in CARRIERS:
            values = c[carrier]
            if not any(values.get(y, 0) > 0 for y in years):
                continue
            spec = end_use_spec(c["kind"], carrier, c.get("endUse"))
            eff = spec["efficiency"]
            for y in years:
                useful[y] += values.get(y, 0.0) * eff
            co2 = gas_ef / eff * EMISSION_FACTOR if carrier == "gas" else 0.0
            t = {
                "id": f"USE_{commodity}_{CARRIER_TAG[carrier]}",
                "capacity_activity_unit_ratio": PJ_PER_GW_YEAR,
                "operating_modes": [_mode({CARRIERS[carrier]: 1 / eff}, {commodity: 1.0}, co2=co2)],
            }
            if not kind["switching"]:
                # No switching between carriers: the carrier supplies exactly its share in the dashboard
                t["activity_annual_min"] = {str(y): values.get(y, 0.0) * eff / J_PER_PJ for y in years}
            else:
                t.update(_economics(spec))
                # The fleet is sized by its average yearly use (capacityFactor). In any one timeslice it may run at full
                # capacity (to cover the peak), but over the year at most capacityFactor: a boiler serves only its own
                # building, so the existing gas boilers can't take over heat from the oil boilers without new build.
                cf = spec.get("capacityFactor", 1.0)
                if cf < 1:
                    t["availability_factor"] = cf
                life = spec.get("operatingLife") or 1
                fleet = values.get(base, 0.0) * eff / (cf * SECONDS_PER_YEAR) / W_PER_GW
                t["residual_capacity"] = {str(y): fleet * max(0.0, 1 - (y - base) / life) for y in years}
                # New capacity per year: a share of the fleet the sector's peak useful demand needs (stock turnover)
                peak = max(values.get(y, 0.0) for y in years) * eff / (cf * SECONDS_PER_YEAR) / W_PER_GW
                share = kind.get("maxAnnualSwitch")
                cap = UNBOUNDED if share is None else max(share * peak, 1e-6)
                t["capacity_additional_max"] = _no_build_before(None, years, cap)
                # History: the carrier split is the dashboard's
                held = {str(y): values.get(y, 0.0) * eff / J_PER_PJ for y in years if y <= history}
                if held:
                    t["activity_annual_min"] = {str(y): held.get(str(y), 0.0) for y in years}
            techs.append(t)
        demands[commodity] = {"kind": c["kind"], "useful": useful}
    return techs, demands


def _import_limit(f: dict, years: list[int], run_cap: float | None = None) -> dict[str, float] | None:
    """activity_annual_max (PJ) of a fuel import: 0 before its earliestYear, then the lower of its activityAnnualMax
    (J/y) and the run's cap `run_cap` (J/y), if any."""
    cap = f.get("activityAnnualMax")
    if run_cap is not None:
        cap = run_cap if cap is None else min(cap, run_cap)
    limit = _from_year(f.get("earliestYear"), years)
    if cap is None:
        return limit
    cap_pj = cap / J_PER_PJ
    return {str(y): min(cap_pj, limit[str(y)]) if limit else cap_pj for y in years}


def _fuels(years: list[int], system: dict) -> list[dict]:
    """Fuel imports (at the system's prices, $/J, constant or a path) and the blend behind the `Fuels` carrier."""
    es = energy_system()
    techs = []
    for f in es["fuelImports"]:
        c = f["commodity"]
        if c in system["fuelPaths"]:  # a price that changes over the years: one value per model year
            cost = {str(y): fuel_price_at(system, c, y) * VAR_FACTOR for y in years}
        else:
            cost = system["fuelPrices"][c] * VAR_FACTOR
        t = {
            "id": f"IMP_{c}",
            "capacity_activity_unit_ratio": PJ_PER_GW_YEAR,
            "operating_modes": [_mode({}, {c: 1.0}, cost=cost)],
        }
        # The run's gas limits (m³) apply to the natural-gas import only; with the file's own limits the lower one holds
        run_annual = run_total = None
        if c == GAS_COMMODITY:
            run_annual = None if system["gasAnnualMax"] is None else system["gasAnnualMax"] * J_PER_M3_GAS
            run_total = None if system["gasTotalMax"] is None else system["gasTotalMax"] * J_PER_M3_GAS
        limit = _import_limit(f, years, run_annual)
        if limit:
            t["activity_annual_max"] = limit
        totals = [x for x in (f.get("activityTotalMax"), run_total) if x is not None]  # J over the model period
        if totals:
            t["activity_total_max"] = {es["region"]: min(totals) / J_PER_PJ}
        techs.append(t)
    for commodity, b in _without_comments(es["fuelBlends"]).items():
        techs.append(
            {
                "id": f"BLD_{commodity}",
                "capacity_activity_unit_ratio": PJ_PER_GW_YEAR,
                "operating_modes": [_mode({commodity: 1.0}, {"Fuels": 1.0}, co2=b["emissionFactor"] * EMISSION_FACTOR)],
            }
        )
    return techs


def _source_tech(src: dict, cat: dict, mode: RunMode, years: list[int]) -> dict:
    """The technology of one supply-scenario source."""
    es = energy_system()
    output = cat.get("output", "Electricity")
    eff = src.get("efficiency") or 1.0
    fuel = src.get("inputFuel")
    inputs = {fuel: 1 / eff} if fuel and output != "none" else {}
    outputs = {output: 1.0} if output != "none" else {}
    var = (src.get("variableCost") or 0.0) * VAR_FACTOR
    # A technology that runs on electricity (green hydrogen) emits nothing of its own here: the emissions of the
    # electricity it uses are already counted where that electricity is generated.
    co2 = 0.0 if fuel == "Electricity" else (src.get("emissionFactor") or 0.0) * EMISSION_FACTOR
    t: dict = {
        "id": cat["technology"],
        "capacity_activity_unit_ratio": PJ_PER_GW_YEAR,
        **_economics(src),
        "operating_modes": [_mode(inputs, outputs, cost=var, co2=co2 if outputs else 0.0)],
        "include_in_joint_reserve_margin": float(src["capacityCredit"]),
    }
    if outputs:
        profile = src.get("profile")
        if profile:
            shape = _shape(es["capacityProfiles"][profile])
            t["capacity_factor"] = {ts: min(1.0, src["capacityFactor"] * v) for ts, v in shape.items()}
        else:
            t["capacity_factor"] = max(es["dispatchableAvailability"], src["capacityFactor"])
    # The existing fleet: the base-year power, constant until its retirement year
    base = years[0]
    fleet = source_capacity({**src, "retireYear": None}, base) / W_PER_GW if src["enabled"] else 0.0
    retire = src.get("retireYear")
    t["residual_capacity"] = {str(y): fleet if (retire is None or y < retire) else 0.0 for y in years}
    if not src["enabled"]:
        t["capacity_gross_max"] = _flat(0.0, years)
        return t
    ceiling = src.get("maxPower")
    if src["key"] in LIMITED_IN_EVERY_MODE:
        # The potential is a physical limit of the interconnectors: it holds in every run mode (the scenario's own cap,
        # else the catalogue's sample potential)
        if ceiling is None and cat.get("potentialGW") is not None:
            ceiling = cat["potentialGW"] * W_PER_GW
    elif mode != "capped":
        ceiling = None
    if ceiling is not None:
        t["capacity_gross_max"] = _flat(ceiling / W_PER_GW, years)
    if mode == "follow":
        t["capacity_gross_min"] = {str(y): source_capacity(src, y) / W_PER_GW for y in years}
        if "capacity_gross_max" in t:  # follow + תקרה: התקרה לא מתחת לעקומה
            t["capacity_gross_max"] = {
                y: max(v, t["capacity_gross_min"][y]) for y, v in t["capacity_gross_max"].items()
            }
    start = src.get("earliestYear")
    if mode == "follow" and start is not None:
        # follow: the dashboard curve may rise before earliestYear; then building is allowed from its first rising year
        rise = next((int(y) for y, v in t["capacity_gross_min"].items() if v > fleet + 1e-9), None)
        start = start if rise is None else min(start, rise)
    cap = max_annual_build(src)
    adds = _no_build_before(start, years, cap)
    if mode == "follow":
        # The dashboard curve's own yearly rise is always allowed, plus replacing what was built one operating life
        # earlier (batteries last ~15 years, so holding their curve means rebuilding them).
        curve = t["capacity_gross_min"]
        rise = {y: max(0.0, curve[str(y)] - curve[str(y - 1)]) for y in years[1:]}
        life = int(src.get("operatingLife") or 0)
        for y in years[1:]:
            if adds[str(y)] > 0:
                adds[str(y)] = max(adds[str(y)], rise[y] + (rise.get(y - life, 0.0) if life else 0.0))
    _hold_history(t, src, years, adds)
    t["capacity_additional_max"] = adds
    return t


def _hold_history(t: dict, src: dict, years: list[int], adds: dict[str, float]) -> None:
    """Years up to historyUntil: capacity = the dashboard curve (never below the residual fleet), built freely."""
    history = history_until()
    past = [y for y in years[1:] if y <= history]
    if not past:
        return
    lo = dict(t.get("capacity_gross_min") or _flat(0.0, years))
    hi = dict(t.get("capacity_gross_max") or _flat(UNBOUNDED, years))
    for y in past:
        k = str(y)
        curve = source_capacity(src, y) / W_PER_GW
        lo[k] = curve
        hi[k] = max(curve, t["residual_capacity"][k])
        adds[k] = UNBOUNDED
    t["capacity_gross_min"] = lo
    t["capacity_gross_max"] = hi


def _reserve_margin(years: list[int], full: float | None = None) -> dict[str, float]:
    """The planning reserve per year: none up to the base year / historyUntil (the fleet is given), then ramped
    linearly from 1 to `reserveMargin` over `reserveMarginRampYears`, so the capped yearly build can reach it."""
    es = energy_system()
    last = max(years[0], history_until())
    full = es["reserveMargin"] if full is None else full
    ramp = es.get("reserveMarginRampYears") or 0
    out = {}
    for y in years:
        if y <= last:
            out[str(y)] = 0.0
        else:
            out[str(y)] = full if ramp <= 0 else 1 + (full - 1) * min(1.0, (y - last) / ramp)
    return out


def build_model_dict(demand: dict, supply: dict, run_mode: RunMode = "free", system: dict | None = None) -> dict:
    """The model (a tz-osemosys dict, in osemosys_israel's layout) of a scenario; `system` = the run's overrides."""
    es = energy_system()
    region = es["region"]
    years = model_years(demand)
    eff = effective_system(system, years[0], years[-1])
    split = _year_split()
    cat = {s["key"]: s for s in catalog()["sources"]}

    use_techs, demands = _end_use(final_energy(demand), years)
    techs = [_source_tech(s, cat[s["key"]], run_mode, years) for s in supply["sources"] if s["key"] in cat]
    techs += _fuels(years, eff) + use_techs
    if cdr_wanted(eff):
        techs.append(_cdr(years, eff))

    used = {c for t in techs for m in t["operating_modes"] for c in m.get("input_activity_ratio", {})}
    made = {c for t in techs for m in t["operating_modes"] for c in m.get("output_activity_ratio", {})}
    commodities = []
    for c in sorted(used | made, key=lambda x: (x in demands, x)):
        item: dict = {"id": c}
        if c in demands:
            d = demands[c]
            item["demand_annual"] = {region: _yearly(d["useful"], years, 1 / J_PER_PJ)}
            shape = _shape(es["demandProfiles"].get(d["kind"]))
            total = sum(shape[ts] * f for ts, f in split.items())
            item["demand_profile"] = {ts: shape[ts] * f / total for ts, f in split.items()}
        if c == "Electricity":
            item["include_in_joint_reserve_margin"] = True
        commodities.append(item)

    # The carbon price is a path: one penalty per model year (a flat path gives the same number every year)
    penalty = carbon_penalty(eff, years)
    return {
        "id": f"israel_{demand.get('preset') or 'custom'}_{supply.get('preset') or 'custom'}_{run_mode}",
        "time_definition": {
            "id": "israel_time_definition",
            "years": years,
            "timeslices": list(split),
            "year_split": split,
        },
        "regions": [{"id": region}],
        "discount_rate": eff["discountRate"],
        # The base year is the existing fleet and the years up to historyUntil are held at the dashboard's capacity, so
        # the planning reserve applies only after them, phased in (see _reserve_margin).
        "reserve_margin": _reserve_margin(years, eff["reserveMargin"]),
        "commodities": commodities,
        "impacts": [
            {"id": "CO2", **({"penalty": {region: penalty}} if penalty else {})},
            *([{"id": CDR_IMPACT}] if cdr_wanted(eff) else []),
        ],
        "technologies": techs,
    }


def build_model(demand: dict, supply: dict, run_mode: RunMode = "free", system: dict | None = None):
    """A tz-osemosys model ready to solve."""
    from tz.osemosys import Model

    model = Model(**build_model_dict(demand, supply, run_mode, system))
    limit_output_ramp(model, supply, model_years(demand))
    return model


def target_path(base_co2: float, target: float, years: list[int]) -> dict[int, float]:
    """The cap on net CO2 (Mt) in each year after the history years: linear from the base year's emissions (the level
    the history years hold) down to `target` x that at the horizon. The years up to `historyUntil` have no cap."""
    last = max(years[0], history_until())
    horizon = years[-1]
    return {
        y: base_co2 * (1 - (1 - target) * (y - last) / (horizon - last)) for y in years if y > last and horizon > last
    }


def add_emission_target(model, path: dict[int, float]) -> list[int]:
    """Adds `CO2[y] - removed by CDR[y] <= path[y]` for the years of `path` and returns them. Added to the linopy
    model (named `EMTARGET_<year>`, so the solution's duals can be read), like the output ramp: the exported YAML does
    not carry it.
    `path` must hold numbers (Mt), not a share of the model's own base-year emissions: the optimiser would inflate the
    base year to loosen every later cap."""
    model._build()
    emissions = model._linear_expressions["AnnualEmissions"]
    gross, removed = emissions.sel(EMISSION="CO2"), emissions.sel(EMISSION=CDR_IMPACT)
    for y, cap in path.items():
        model._m.add_constraints(gross.sel(YEAR=y).sum() - removed.sel(YEAR=y).sum() <= cap, name=f"{TARGET_PREFIX}{y}")
    return list(path)


def output_ramp(src: dict, cat: dict) -> float:
    """The most a source's yearly output (PJ) may rise from one year to the next: one year's maximum build
    (`max_annual_build`, GW) running at the availability the model gives it (a dispatchable source: at least
    `dispatchableAvailability`)."""
    es = energy_system()
    availability = max(es["dispatchableAvailability"], src["capacityFactor"])
    return max_annual_build(src) * availability * PJ_PER_GW_YEAR


def limit_output_ramp(model, supply: dict, years: list[int]) -> None:
    """Adds `output[y] - output[y-1] <= output_ramp` for the `RAMPED_OUTPUT` sources, for every year after the history.

    A source can idle for years (import capacity is cheap firm capacity for the reserve margin) and then run at full
    capacity in one year; its capacity grows by at most `maxBuildRate` a year, but nothing else limits how fast its
    output may rise. tz-osemosys has no parameter for this, so the constraint is added to the linopy model through its
    private `_m` / `_linear_expressions` (tz-osemosys is pinned in constraints.txt; a test fails when they change).
    The exported osemosys_israel YAML (`export.py`) cannot carry it.
    """
    cat = {s["key"]: s for s in catalog()["sources"]}
    first = max(years[0], history_until()) + 1
    model._build()
    activity = model._linear_expressions["TotalTechnologyAnnualActivity"]
    for src in supply["sources"]:
        key = src["key"]
        if key not in RAMPED_OUTPUT or key not in cat or not src["enabled"] or max_annual_build(src) >= UNBOUNDED:
            continue
        rate = output_ramp(src, cat[key])
        tech = activity.sel(TECHNOLOGY=cat[key]["technology"])
        for y in years:
            if y >= first and y - 1 in years:
                model._m.add_constraints(
                    tech.sel(YEAR=y) - tech.sel(YEAR=y - 1) <= rate,
                    name=f"RAMP_{cat[key]['technology']}_{y}",
                )
