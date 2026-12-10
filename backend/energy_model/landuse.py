"""Land use of the supply sources (port of src/model/landUse.ts): m² per source and year."""

from __future__ import annotations

from typing import Any

from .supply import source_capacity

SupplyScenario = dict[str, Any]


def land_footprint(source: dict, year: int, base_year: int) -> float:
    """The land footprint (m² per W) of capacity built in `year`: the base-year `landUse`, falling by
    `landUseImprovement` every year after `base_year`. No `landUse` = 0."""
    return (source.get("landUse") or 0) * (1 - (source.get("landUseImprovement") or 0)) ** max(0, year - base_year)


def compute_land_use(scenario: SupplyScenario, years: list[int]) -> list[dict]:
    """{year, source, area} (m²) for every year of `years` and every source.

    Capacity keeps the footprint of the year it was built: the base-year fleet has the base-year footprint, every
    increase in installed power adds its power × that year's footprint, and a decrease removes land in proportion.

    Parity only: nothing in the server calls it; the goldens keep it equal to the TS engine.
    """
    if not years:
        return []
    base, last = min(years), max(years)
    by_year: dict[int, list[dict]] = {y: [] for y in years}
    for s in scenario["sources"]:
        prev = source_capacity(s, base)
        area = prev * land_footprint(s, base, base)
        for year in range(base, last + 1):
            if year > base:
                power = source_capacity(s, year)
                if power >= prev:
                    area = area + (power - prev) * land_footprint(s, year, base)
                else:
                    area = area * (power / prev) if prev > 0 else 0
                prev = power
            if year in by_year:
                by_year[year].append({"year": year, "source": s["key"], "area": area})
    return [p for y in years for p in by_year[y]]
