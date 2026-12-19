"""פותר את המודל ומחזיר את התוצאות במונחי הדשבורד וב-SI: הספק (W) וייצור (J) לכל מקור, יבוא דלקים (J), תמהיל
הנשאים של כל מגזר (J), פליטות (kg) ועלות ($) לכל שנה."""

from __future__ import annotations

import time
from typing import Any

from ..data import catalog
from .build import (
    CARRIER_TAG,
    CDR_IMPACT,
    J_PER_PJ,
    KG_PER_MT,
    TARGET_PREFIX,
    USD_PER_MUSD,
    W_PER_GW,
    RunMode,
    add_emission_target,
    build_model,
    carbon_penalty,
    effective_system,
    end_use_overrides,
    end_use_spec,
    energy_system,
    model_years,
    sector_commodities,
    target_path,
)

#: The emissions key of every technology that isn't a dashboard source (fuels burnt in final use). The fuel blends and
#: the direct-gas end-use technologies get a sub-key (`_finalUse:<fuel>`) so the chart can split the group.
FINAL_USE_KEY = "_finalUse"
FINAL_USE_GAS = f"{FINAL_USE_KEY}:gas"
#: The emissions key of carbon dioxide removal (negative CO2).
CDR_KEY = "cdr"


def final_use_key(tech_id: str) -> str:
    """The emissions key of a technology that isn't a dashboard source: `_finalUse:<fuel>` or plain `_finalUse`."""
    if tech_id.startswith("BLD_"):
        return f"{FINAL_USE_KEY}:{tech_id.removeprefix('BLD_')}"
    if tech_id.startswith("USE_") and tech_id.endswith("_GAS"):
        return FINAL_USE_GAS
    return FINAL_USE_KEY


#: Default time limit for a solve (seconds).
DEFAULT_TIME_LIMIT = 1800


def _series(da, **sel) -> dict[int, float]:
    """{שנה: ערך} של משתנה פתרון, אחרי בחירה וסיכום של כל שאר הממדים."""
    x = da.sel(**sel)
    for d in list(x.dims):
        if d != "YEAR":
            x = x.sum(d)
    return {int(y): float(v) for y, v in zip(x["YEAR"].values, x.values)}


def _has(da, dim: str, value: str) -> bool:
    return value in set(da.coords[dim].values)


def _carbon_charge(co2_mt: dict[int, float], system: dict | None, years: list[int]) -> dict[int, float]:
    """The discounted carbon charge per year (M$): emissions (Mt) x the year's penalty (M$/Mt), discounted as the
    solver does (mid-year, `DiscountFactorMid`). tz-osemosys does not expose the penalty as a variable: rebuilt here."""
    eff = effective_system(system, years[0], years[-1])
    penalty = carbon_penalty(eff, years)
    rate = eff["discountRate"]
    return {y: co2_mt.get(y, 0.0) * penalty.get(str(y), 0.0) / (1 + rate) ** (y - years[0] + 0.5) for y in years}


def summarize(solution, demand: dict, system: dict | None = None) -> dict[str, Any]:
    """The results of a solution, in SI (`system` = the run's overrides, needed for the carbon charge)."""
    cap = solution["GrossCapacity"]
    prod = solution["ProductionByTechnology"]
    activity = solution["TotalTechnologyAnnualActivity"]
    years = [int(y) for y in cap.coords["YEAR"].values]
    zero = dict.fromkeys(years, 0.0)

    def tech(da, tid: str, scale: float, **sel) -> dict[int, float]:
        if not _has(da, "TECHNOLOGY", tid) or any(not _has(da, k, v) for k, v in sel.items()):
            return zero
        return {y: v * scale for y, v in _series(da, TECHNOLOGY=tid, **sel).items()}

    imports: dict[str, dict[int, float]] = {}
    for f in energy_system()["fuelImports"]:
        acc = imports.setdefault(f["source"], dict(zero))
        for y, v in tech(activity, f"IMP_{f['commodity']}", J_PER_PJ).items():
            acc[y] += v

    capacity, production = [], []
    for s in catalog()["sources"]:
        tid = s["technology"]
        power = tech(cap, tid, W_PER_GW)
        elec = tech(prod, tid, J_PER_PJ, FUEL="Electricity")
        h2 = tech(prod, tid, J_PER_PJ, FUEL="Hydrogen")
        fuel = imports.get(s["key"], zero)
        for y in years:
            capacity.append({"year": y, "source": s["key"], "power": power[y]})
            production.append(
                {"year": y, "source": s["key"], "electricity": elec[y], "hydrogen": h2[y], "fuelImport": fuel[y]}
            )

    # Carrier mix: the final energy each end-use technology consumes
    # (activity = useful output, divided by the efficiency)
    end_use = []
    kinds = sector_commodities()
    kind_of = {v["commodity"]: v["kind"] for v in kinds.values()}
    overrides = end_use_overrides(demand)
    by_tag = {tag: carrier for carrier, tag in CARRIER_TAG.items()}
    for tid in (str(t) for t in activity.coords["TECHNOLOGY"].values):
        if not tid.startswith("USE_"):
            continue
        commodity, tag = tid[4:].rsplit("_", 1)
        carrier = by_tag.get(tag)
        if carrier is None or commodity not in kind_of:
            continue
        eff = end_use_spec(kind_of[commodity], carrier, overrides.get(commodity))["efficiency"]
        series = tech(activity, tid, J_PER_PJ / eff)
        end_use += [{"year": y, "commodity": commodity, "carrier": carrier, "energy": series[y]} for y in years]

    em = solution["AnnualTechnologyEmission"]
    gross = _series(em, EMISSION="CO2") if _has(em, "EMISSION", "CO2") else zero
    # Carbon dioxide removal (Mt): subtracted from the emissions here and in the target constraint, never in the penalty
    removed = _series(em, EMISSION=CDR_IMPACT) if _has(em, "EMISSION", CDR_IMPACT) else zero
    co2 = {y: gross[y] - removed[y] for y in years}
    # Emissions per dashboard source; every other technology (fuels burnt in final use) goes to one bucket
    source_of = {s["technology"]: s["key"] for s in catalog()["sources"]}
    by_source: dict[str, dict[int, float]] = {}
    if _has(em, "EMISSION", "CO2"):
        for tid in (str(t) for t in em.coords["TECHNOLOGY"].values):
            key = source_of.get(tid) or final_use_key(tid)
            acc = by_source.setdefault(key, dict(zero))
            for y, v in _series(em, EMISSION="CO2", TECHNOLOGY=tid).items():
                acc[y] += v * KG_PER_MT
    if any(removed.values()):
        by_source[CDR_KEY] = {y: -removed[y] * KG_PER_MT for y in years}
    order = [s["key"] for s in catalog()["sources"]] + sorted(k for k in by_source if k not in source_of.values())
    emissions_by_source = [
        {"year": y, "source": k, "co2": by_source[k][y]} for k in order if k in by_source for y in years
    ]
    # TotalDiscountedCost includes the carbon charge (the emission penalty). The reported cost leaves it out, so runs at
    # different carbon prices compare; the discounted charge is its own field (`carbonCharge`, $).
    cost = _series(solution["TotalDiscountedCost"])
    charge = _carbon_charge(gross, system, years)
    cost = {y: v - charge.get(y, 0.0) for y, v in cost.items()}
    return {
        "years": years,
        "capacity": capacity,
        "production": production,
        "endUse": end_use,
        "emissions": [{"year": y, "co2": co2.get(y, 0.0) * KG_PER_MT} for y in years],
        "emissionsBySource": emissions_by_source,
        "cost": [{"year": y, "discountedCost": cost.get(y, 0.0) * USD_PER_MUSD} for y in years],
        "objective": float(sum(cost.values())) * USD_PER_MUSD,
        "carbonCharge": float(sum(charge.values())) * USD_PER_MUSD,
    }


def _target_report(model, eff: dict, years: list[int], base_co2: float, path: dict[int, float]) -> dict[str, Any]:
    """The emissions target of a run: the base-year CO2 (kg), the cap per year (kg) and the carbon price that gives the
    same result (`impliedPrice`, $/kg per year).

    The price of a year is the dual of its cap: the cost (discounted M$) of one more Mt. Undiscounted with the solver's
    own mid-year factor, `-dual x (1 + r)^(year - base + 0.5)` is the carbon price of that year ($/t = M$/Mt), which
    makes the model emit what the cap allows without the cap. Zero where the cap does not bind; never above the CDR
    price while removal is unlimited."""
    rate = eff["discountRate"]
    price = {}
    for y in path:
        dual = float(model._m.constraints[f"{TARGET_PREFIX}{y}"].dual.values.sum())
        price[y] = max(0.0, -dual * (1 + rate) ** (y - years[0] + 0.5)) * USD_PER_MUSD / KG_PER_MT
    return {
        "target": eff["emissionTarget"],
        "baseCo2": base_co2 * KG_PER_MT,
        "path": [{"year": y, "co2": v * KG_PER_MT} for y, v in path.items()],
        "impliedPrice": [{"year": y, "price": price[y]} for y in path],
    }


def _say(t0: float, message: str) -> None:
    """שורת התקדמות בלוג ההרצה (עם הזמן מההתחלה), נכתבת מיד."""
    print(f"[{time.monotonic() - t0:6.1f}s] {message}", flush=True)


def run(
    demand: dict,
    supply: dict,
    run_mode: RunMode = "free",
    time_limit: float = DEFAULT_TIME_LIMIT,
    system: dict | None = None,
) -> dict[str, Any]:
    """בונה, פותר ומסכם. status: "optimal", או "failed" עם termination של הפותר.

    שלבי ההרצה נכתבים ל-stdout (בתהליך הרקע: לקובץ הלוג), כך שאפשר לעקוב אחריה בזמן אמת.
    """
    t0 = time.monotonic()
    _say(t0, f"building the OSeMOSYS model (run mode: {run_mode})")
    model = build_model(demand, supply, run_mode, system)
    years = model_years(demand)
    eff = effective_system(system, years[0], years[-1])
    target = eff["emissionTarget"]
    path: dict[int, float] = {}
    base_co2 = 0.0
    if target is not None:
        # The target is a share of the base year's emissions, a fixed number: solve once without it to read them (a cap
        # relative to the model's own base-year variable would let the optimiser inflate the base year).
        _say(t0, "solving the model without the target to find the base-year emissions")
        status, termination = model.solve(solver_name="highs", time_limit=time_limit)
        if status != "ok":
            _say(t0, f"solver finished without a solution: {termination}")
            return {"status": "failed", "termination": str(termination), "seconds": time.monotonic() - t0}
        base_co2 = _series(model.solution["AnnualTechnologyEmission"], EMISSION="CO2")[years[0]]
        path = target_path(base_co2, target, years)
        add_emission_target(model, path)
        _say(t0, f"base-year emissions {base_co2:.1f} Mt; target {target:.0%} of them in {years[-1]}")
    _say(t0, "building the LP and solving with HiGHS")
    status, termination = model.solve(solver_name="highs", time_limit=time_limit)
    elapsed = time.monotonic() - t0
    if status != "ok":
        _say(t0, f"solver finished without a solution: {termination}")
        return {"status": "failed", "termination": str(termination), "seconds": elapsed}
    _say(t0, "summarising the results")
    result = summarize(model.solution, demand, system)
    if target is not None:
        result["emissionTarget"] = _target_report(model, eff, years, base_co2, path)
    charge = f" + carbon charge {result['carbonCharge'] / 1e9:.2f}" if result["carbonCharge"] else ""
    _say(t0, f"done: objective {result['objective'] / 1e9:.2f}{charge} billion $")
    return {"status": "optimal", "termination": str(termination), "seconds": elapsed, **result}
