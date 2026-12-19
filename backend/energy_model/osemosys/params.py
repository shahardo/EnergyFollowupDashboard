"""פרמטרי המודל של הרצה: מה שהפותר קיבל (הביקוש, העלויות, אורך החיים, הגבולות...), בטבלאות קריאות.

הכול נלקח מהמודל שנבנה (build_model_dict), ביחידות המודל: PJ, GW, M$ (M$/GW = $/kW, M$/PJ = $/GJ), Mt/PJ.
"""

from __future__ import annotations

from typing import Any

from ..lcoe import fuel_price_at
from ..units import M3_PER_BCM
from .build import (
    CARRIER_TAG,
    UNBOUNDED,
    RunMode,
    build_model_dict,
    cdr_cost,
    cdr_wanted,
    effective_system,
    energy_system,
    sector_commodities,
)

#: A technology's group, by the prefix of its id.
GROUPS = {"PWR_": "supply", "H2_": "supply", "STO_": "supply", "USE_": "endUse", "IMP_": "import", "BLD_": "blend"}

#: Supply sources that are imports: listed in the "import" group, with the other imports, not under supply.
IMPORT_SOURCES = frozenset({"importElectricity"})


def _values(x: Any) -> list[float]:
    """הערכים של פרמטר (מספר, {שנה: ערך} או {אזור: {שנה: ערך}})."""
    if isinstance(x, int | float):
        return [float(x)]
    if isinstance(x, dict):
        return [v for item in x.values() for v in _values(item)]
    return []


def _span(x: Any) -> dict[str, float] | None:
    """{min, max} של פרמטר שנתי, בלי השנים שבהן הוא "ללא גבול" (None אם אין גבול באף שנה).

    גבול שהוא רק "0 לפני שנה מסוימת" (יבוא שמתחיל מאוחר) הוא None כאן: השנה מופיעה בטבלת הדלקים / בשנת הבנייה.
    """
    v = _values(x)
    bounded = [a for a in v if a < UNBOUNDED]
    if not bounded or (len(bounded) < len(v) and not any(bounded)):
        return None
    return {"min": min(bounded), "max": max(bounded)}


def _first_build(x: dict | None) -> int | None:
    """השנה הראשונה שבה מותרת בנייה חדשה (None: אין מגבלה)."""
    if not x:
        return None
    open_years = [int(y) for y, v in x.items() if v > 0]
    return min(open_years) if open_years else None


def _build_max(x: dict | None) -> dict[str, float] | None:
    """{min, max} of the yearly new-build cap (GW/yr) over the years it is open and bounded (None: no cap)."""
    if not x:
        return None
    capped = [v for v in x.values() if 0 < v < UNBOUNDED]
    return {"min": min(capped), "max": max(capped)} if capped else None


def parameters(demand: dict, supply: dict, run_mode: RunMode = "free", system: dict | None = None) -> dict[str, Any]:
    """The model's parameters of a scenario: system, demand, technologies, fuels. `system` = the run's overrides; the
    values saved are the effective ones (overrides on top of energySystem.json)."""
    m = build_model_dict(demand, supply, run_mode, system)
    years = m["time_definition"]["years"]
    eff = effective_system(system, years[0], years[-1])
    split = m["time_definition"]["year_split"]
    region = m["regions"][0]["id"]

    # Names: sectors and sub-sectors from the demand scenario, sources from the supply scenario
    sector_label = {}
    for s in demand["sectors"]:
        sector_label[s["key"]] = s.get("label") or s["key"]
        for sub in s.get("subSectors") or []:
            sector_label[sub["key"]] = sub.get("label") or sub["key"]
    commodity_sector = {v["commodity"]: k for k, v in sector_commodities().items()}
    source_label = {s["key"]: s.get("label") or s["key"] for s in supply["sources"]}
    carrier_of = {tag: carrier for carrier, tag in CARRIER_TAG.items()}

    demand_rows = []
    for c in m["commodities"]:
        if "demand_annual" not in c:
            continue
        key = commodity_sector.get(c["id"])
        annual = c["demand_annual"][region]
        demand_rows.append(
            {
                "commodity": c["id"],
                "sector": key,
                "label": sector_label.get(key, c["id"]),
                "values": [float(annual.get(str(y), 0.0)) for y in years],
            }
        )

    techs = []
    for t in m["technologies"]:
        tid = t["id"]
        group = next((g for p, g in GROUPS.items() if tid.startswith(p)), "other")
        mode = t["operating_modes"][0]
        if group == "supply" and tid.split("_", 1)[1] in IMPORT_SOURCES:
            group = "import"
        row: dict[str, Any] = {"id": tid, "group": group}
        if group == "supply" or tid.startswith("PWR_"):
            key = tid.split("_", 1)[1]
            row.update(source=key, label=source_label.get(key, key))
        elif group == "endUse":
            commodity, tag = tid[4:].rsplit("_", 1)
            key = commodity_sector.get(commodity)
            row.update(sector=key, carrier=carrier_of.get(tag), label=sector_label.get(key, commodity))
        else:
            row["label"] = tid.split("_", 1)[-1]
        cf = t.get("capacity_factor")
        if isinstance(cf, dict):  # לפי פרק זמן: הממוצע המשוקלל על השנה
            cf = sum(v * split[ts] for ts, v in cf.items())
        residual = t.get("residual_capacity")
        opex_variable = mode.get("opex_variable")
        if isinstance(opex_variable, dict):  # a price that changes over the years: the base year's value
            opex_variable = opex_variable[str(years[0])]
        emission = (mode.get("emission_activity_ratio") or {}).get("CO2")
        row.update(
            inputs=mode.get("input_activity_ratio") or {},
            outputs=sorted(mode.get("output_activity_ratio") or {}),
            capex=t.get("capex"),
            opexFixed=t.get("opex_fixed"),
            opexVariable=opex_variable,
            operatingLife=t.get("operating_life"),
            capacityFactor=cf,
            reserveCredit=t.get("include_in_joint_reserve_margin"),
            residualCapacity=float(residual.get(str(years[0]), 0.0)) if residual else None,
            capacityMax=_span(t.get("capacity_gross_max")),
            capacityMin=_span(t.get("capacity_gross_min")),
            activityMin=_span(t.get("activity_annual_min")),
            activityMax=_span(t.get("activity_annual_max")),
            firstBuildYear=_first_build(t.get("capacity_additional_max")),
            buildMax=_build_max(t.get("capacity_additional_max")),
            emission=emission,
        )
        techs.append(row)

    fuels = [
        {
            "commodity": f["commodity"],
            "source": f["source"],
            "label": source_label.get(f["source"], f["source"]),
            "price": eff["fuelPrices"][f["commodity"]] * 1e9,  # $/J → $/GJ (= M$/PJ), in the base year
            # The horizon-year price when it differs from the base year's (linear change between them), else None
            "priceEnd": (
                fuel_price_at(eff, f["commodity"], years[-1]) * 1e9 if f["commodity"] in eff["fuelPaths"] else None
            ),
            "earliestYear": f.get("earliestYear"),
        }
        for f in energy_system()["fuelImports"]
    ]
    impact = next((i for i in m["impacts"] if i["id"] == "CO2"), {})
    penalty = (impact.get("penalty") or {}).get(region, {})
    return {
        "units": {"energy": "PJ", "power": "GW", "capex": "$/kW", "variable": "$/GJ", "emission": "Mt/PJ"},
        "system": {
            "modelId": m["id"],
            "runMode": run_mode,
            "region": region,
            "years": years,
            "timeslices": split,
            "discountRate": m["discount_rate"],
            # the planning reserve (the base year, the existing fleet, has none)
            "reserveMargin": max(m["reserve_margin"].values()),
            # The carbon price per model year, M$/Mt = $/t (a path, not one number)
            "carbonPrice": [float(penalty.get(str(y), 0.0)) for y in years],
            # The natural-gas limits of the run, in BCM per year / BCM over the model period (None = no limit)
            "gasAnnualMax": None if eff["gasAnnualMax"] is None else eff["gasAnnualMax"] / M3_PER_BCM,
            "gasTotalMax": None if eff["gasTotalMax"] is None else eff["gasTotalMax"] / M3_PER_BCM,
            # The net CO2 of the horizon year as a fraction of the base year's (None = no target), and the price of
            # carbon dioxide removal per model year in $/t (None while the model has no CDR technology)
            "emissionTarget": eff["emissionTarget"],
            "cdrPrice": [float(v) for v in cdr_cost(eff, years).values()] if cdr_wanted(eff) else None,
            "technologies": len(m["technologies"]),
            "commodities": len(m["commodities"]),
        },
        "demand": demand_rows,
        "technologies": techs,
        "fuels": fuels,
    }
