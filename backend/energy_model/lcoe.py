"""Levelised cost of energy of a supply source (port of src/model/lcoe.ts; docs/OPTIMISE-ASSUMPTIONS-PLAN.md §3).

What one MWh from a new plant costs over its life, in the money of its build year, at the model's discount rate. A
screening estimate: the OSeMOSYS solver decides by marginal system cost, not by LCOE. Inputs are SI as stored; results
are $/MWh. Rows use camelCase keys like the TS engine, and omit what has no value.
"""

from __future__ import annotations

from typing import Any

from .constants import FIRM_CREDIT_MIN
from .core import lerp_series
from .data import read_json
from .units import J_PER_MWH, SECONDS_PER_YEAR

#: Upper end of the break-even search ($/kg; 1 = $1000 per tonne) and the number of bisection steps.
BREAK_EVEN_MAX = 1.0
BISECTION_STEPS = 100

Source = dict[str, Any]
System = dict[str, Any]


def carbon_price_at(path: dict, year: int) -> float:
    """The carbon price ($/kg) in `year`: 0 before the first point, linear between points, the last value after."""
    return lerp_series(path["points"], year, "price", "zero")


def flat_carbon(price: float, from_year: int) -> dict:
    """A flat carbon price ($/kg) from `from_year` on."""
    return {"points": [{"year": from_year, "price": price}]}


def default_build_year(source: Source, base_year: int) -> int:
    """The first year a source can be built: the later of the base year and its `earliestYear`."""
    return max(base_year, source.get("earliestYear") or base_year)


def default_system(base_year: int) -> System:
    """The sample system assumptions: discount rate, fuel import prices and the flat `emissionPenalty` ($/kg)."""
    es = read_json("energySystem.json")
    return {
        "discountRate": es["discountRate"],
        "fuelPrices": {f["commodity"]: f["price"] for f in es["fuelImports"]},
        "carbonPrice": flat_carbon(es.get("emissionPenalty") or 0, base_year),
    }


def capex_at(source: Source, year: int, base_year: int) -> float:
    """The capital cost ($/W) of capacity built in `year`: capitalCost × max(capexFloor, (1 + capexTrend)^years).

    `years` counts from the base year. Years up to the base year, and a source with no trend, cost `capitalCost` as
    is. Only the build year matters: a plant keeps the cost it was built at. Twin of `capexAt`.
    """
    base = source.get("capitalCost") or 0
    trend = source.get("capexTrend") or 0
    if not trend or year <= base_year:
        return base
    return base * max(source.get("capexFloor") or 0, (1 + trend) ** (year - base_year))


def fuel_price_at(system: System, commodity: str, year: int) -> float:
    """The price of a fuel ($/J) in `year`: its path (`fuelPaths`) if it has one, the first price before it; else the
    base-year price."""
    path = (system.get("fuelPaths") or {}).get(commodity)
    if not path or not path["points"]:
        return system["fuelPrices"].get(commodity, 0.0)
    if year < path["points"][0]["year"]:
        return path["points"][0]["price"]
    return carbon_price_at(path, year)


def _fuel_per_j(source: Source, system: System, year: int) -> float:
    """The fuel cost of one J of output ($/J) in `year`: input fuel price over efficiency; 0 without an input fuel."""
    fuel = source.get("inputFuel")
    if not fuel:
        return 0.0
    efficiency = source.get("efficiency")
    efficiency = 1 if efficiency is None else efficiency
    return fuel_price_at(system, fuel, year) / efficiency if efficiency > 0 else 0.0


def lcoe(source: Source, system: System, base_year: int, build_year: int | None = None) -> dict | None:
    """The LCOE of a plant built in `build_year`: {lcoe, parts, buildYear, cf} ($/MWh), or None for a source with no
    life or CF, one that runs on Electricity, or a fuel burner whose efficiency is not positive."""
    if build_year is None:
        build_year = default_build_year(source, base_year)
    life = source.get("operatingLife")
    cf = source["capacityFactor"]
    if not life or not cf > 0 or source.get("inputFuel") == "Electricity":
        return None
    efficiency = source.get("efficiency")
    if source.get("inputFuel") and efficiency is not None and not efficiency > 0:
        return None  # burns fuel, makes nothing
    r = system["discountRate"]
    energy = SECONDS_PER_YEAR * cf
    ef = source.get("emissionFactor") or 0
    discounted = 0.0
    carbon_weighted = 0.0
    fuel_weighted = 0.0
    for t in range(1, life + 1):
        df = (1 + r) ** -t
        discounted += df
        carbon_weighted += df * carbon_price_at(system["carbonPrice"], build_year + t)
        fuel_weighted += df * _fuel_per_j(source, system, build_year + t)
    den = discounted * energy
    parts = {
        "capex": capex_at(source, build_year, base_year) / den * J_PER_MWH,
        "fixed": (source.get("fixedCost") or 0) * discounted / den * J_PER_MWH,
        "variable": (source.get("variableCost") or 0) * J_PER_MWH,
        "fuel": fuel_weighted / discounted * J_PER_MWH,
        "carbon": ef * carbon_weighted / discounted * J_PER_MWH,
    }
    total = parts["capex"] + parts["fixed"] + parts["variable"] + parts["fuel"] + parts["carbon"]
    return {"lcoe": total, "parts": parts, "buildYear": build_year, "cf": cf}


def running_cost(source: Source, system: System, year: int) -> float | None:
    """The running cost ($/MWh) of an existing plant in `year`: variable + fuel + CO₂, no capex."""
    if not source.get("operatingLife") or not source["capacityFactor"] > 0 or source.get("inputFuel") == "Electricity":
        return None
    per_j = (
        (source.get("variableCost") or 0)
        + _fuel_per_j(source, system, year)
        + (source.get("emissionFactor") or 0) * carbon_price_at(system["carbonPrice"], year)
    )
    return per_j * J_PER_MWH


def break_even_carbon(
    source: Source, competitor: Source, system: System, base_year: int, build_year: int | None = None
) -> float | None:
    """The flat carbon price ($/kg, from `build_year` on) at which the two have the same LCOE, by bisection; None when
    the source is not costlier at price 0, emits no less, is not cheaper even at $1000/t, or either has no LCOE."""
    if build_year is None:
        build_year = default_build_year(source, base_year)
    if (source.get("emissionFactor") or 0) >= (competitor.get("emissionFactor") or 0):
        return None

    def diff(price: float) -> float | None:
        s = {**system, "carbonPrice": flat_carbon(price, build_year)}
        a = lcoe(source, s, base_year, build_year)
        b = lcoe(competitor, s, base_year, build_year)
        return a["lcoe"] - b["lcoe"] if a and b else None

    d0, d1 = diff(0.0), diff(BREAK_EVEN_MAX)
    if d0 is None or d1 is None or d0 <= 0 or d1 > 0:
        return None
    lo, hi = 0.0, BREAK_EVEN_MAX
    for _ in range(BISECTION_STEPS):
        mid = (lo + hi) / 2
        if diff(mid) > 0:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def lcoe_table(
    supply: dict, system: System, base_year: int, outputs: dict[str, str | None], from_year: int | None = None
) -> list[dict]:
    """One row per source of the scenario: LCOE, parts, running cost and break-even carbon price (against the cheapest
    enabled firm source that emits CO₂), or `unavailable` (`noEnergy` for storage, `electricity` for green hydrogen).
    Every plant is built in its first possible year, or in `from_year` when that is later.

    Parity only: nothing in the server calls it; the goldens keep it equal to the TS engine.
    """
    sources = supply["sources"]
    rows: list[dict] = []
    for s in sources:
        by = max(default_build_year(s, base_year), from_year or 0)
        row: dict = {"key": s["key"], "enabled": s["enabled"], "buildYear": by, "cf": s["capacityFactor"]}
        if outputs.get(s["key"]) == "none":
            row["unavailable"] = "noEnergy"
        else:
            res = lcoe(s, system, base_year, by)
            if res is None:
                row["unavailable"] = "electricity"
            else:
                row["lcoe"] = res["lcoe"]
                row["parts"] = res["parts"]
                row["running"] = running_cost(s, system, by)
        rows.append(row)
    comp: tuple[Source, float] | None = None
    for s, row in zip(sources, rows):
        v = row.get("lcoe")
        if (
            v is None
            or not s["enabled"]
            or s["capacityCredit"] < FIRM_CREDIT_MIN
            or not (s.get("emissionFactor") or 0) > 0
        ):
            continue
        if comp is None or v < comp[1]:
            comp = (s, v)
    if comp is not None:
        for s, row in zip(sources, rows):
            v = row.get("lcoe")
            if v is None:
                continue
            if s["key"] == comp[0]["key"] or v <= comp[1]:
                row["breakEven"] = 0.0
                continue
            be = break_even_carbon(s, comp[0], system, base_year, row["buildYear"])
            if be is not None:
                row["breakEven"] = be
    return rows
