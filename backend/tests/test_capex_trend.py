"""A capital cost that follows the build year (`capexTrend` / `capexFloor` on a supply source): the LCOE, the OSeMOSYS
model, the saved parameters and a real solve. Parity with the TS engine is in test_goldens.py (the catalogue's PV,
wind and battery sources carry a trend, so the goldens' LCOE exercises it)."""

from __future__ import annotations

import logging
import math

import pytest

from energy_model.data import catalog, demand_preset, supply_preset
from energy_model.lcoe import capex_at, default_system, lcoe, lcoe_table
from energy_model.osemosys.build import CAPEX_FACTOR, build_model, build_model_dict
from energy_model.osemosys.params import parameters
from energy_model.osemosys.solve import summarize
from energy_model.units import J_PER_MWH, SECONDS_PER_YEAR

logging.getLogger("linopy").setLevel(logging.WARNING)

BASE = 2025
SYS = default_system(BASE)
SUPPLY = supply_preset("medium", "declared")
SOURCES = {s["key"]: s for s in SUPPLY["sources"]}


def test_capex_at_follows_the_trend_and_stops_at_the_floor():
    s = {"capitalCost": 1.0, "capexTrend": -0.05, "capexFloor": 0.6}
    assert capex_at(s, 2025, BASE) == 1.0 and capex_at(s, 2020, BASE) == 1.0  # no trend up to the base year
    assert math.isclose(capex_at(s, 2030, BASE), 0.95**5)
    assert capex_at(s, 2050, BASE) == 0.6  # 0.95^25 = 0.28, held at the floor
    assert math.isclose(capex_at({**s, "capexFloor": None}, 2050, BASE), 0.95**25)  # no floor
    assert math.isclose(capex_at({"capitalCost": 2.0, "capexTrend": 0.02}, 2035, BASE), 2.0 * 1.02**10)  # rising
    assert capex_at({"capitalCost": 2.0, "capexFloor": 0.5}, 2040, BASE) == 2.0  # a floor alone changes nothing
    assert capex_at({"capexTrend": -0.05}, 2040, BASE) == 0  # no capital cost, no trend effect


def test_the_catalogue_gives_pv_wind_and_batteries_a_falling_cost():
    for key in ("solar", "solarAgro", "solarRooftop", "wind", "storage"):
        s = SOURCES[key]
        assert -0.1 < s["capexTrend"] < 0 and 0 < s["capexFloor"] < 1, key
    assert "capexTrend" not in SOURCES["gas"] and "capexTrend" not in SOURCES["nuclear"]


def test_the_lcoe_uses_the_capex_of_the_build_year():
    pv = SOURCES["solar"]
    early, late = lcoe(pv, SYS, BASE, 2025), lcoe(pv, SYS, BASE, 2040)
    factor = capex_at(pv, 2040, BASE) / pv["capitalCost"]
    assert 0.5 <= factor < 1
    assert math.isclose(late["parts"]["capex"], early["parts"]["capex"] * factor, rel_tol=1e-12)
    # only the capex part moves (the carbon part is 0 here: a flat zero path)
    for part in ("fixed", "variable", "fuel", "carbon"):
        assert math.isclose(late["parts"][part], early["parts"][part], rel_tol=1e-12)
    assert late["lcoe"] < early["lcoe"]
    flat = {**pv, "capexTrend": 0}
    assert lcoe(flat, SYS, BASE, 2040)["lcoe"] == lcoe(flat, SYS, BASE, 2025)["lcoe"]
    # hand computed: capex per MWh = capex / (annuity × energy per W)
    annuity = sum((1 + SYS["discountRate"]) ** -t for t in range(1, pv["operatingLife"] + 1))
    expected = capex_at(pv, 2040, BASE) / (annuity * SECONDS_PER_YEAR * pv["capacityFactor"]) * J_PER_MWH
    assert math.isclose(late["parts"]["capex"], expected, rel_tol=1e-12)


def test_the_table_builds_every_plant_in_the_chosen_year_or_later():
    outputs = {s["key"]: s.get("output") for s in catalog()["sources"]}
    rows = {r["key"]: r for r in lcoe_table(SUPPLY, SYS, BASE, outputs, 2040)}
    assert rows["solar"]["buildYear"] == 2040 and rows["nuclear"]["buildYear"] >= 2040
    assert rows["fusion"]["buildYear"] == max(2040, SOURCES["fusion"].get("earliestYear") or 0)
    default = {r["key"]: r for r in lcoe_table(SUPPLY, SYS, BASE, outputs)}
    assert default["solar"]["buildYear"] == BASE
    assert rows["solar"]["lcoe"] < default["solar"]["lcoe"]
    assert rows["gas"]["lcoe"] == pytest.approx(default["gas"]["lcoe"], rel=0.05)  # no trend; only its fuel years move


def test_the_model_prices_new_capacity_at_the_cost_of_its_build_year():
    techs = {t["id"]: t for t in build_model_dict(demand_preset("medium"), SUPPLY)["technologies"]}
    pv = SOURCES["solar"]
    capex = techs["PWR_solar"]["capex"]
    assert sorted(capex, key=int) == [str(y) for y in range(2025, 2051)]
    assert capex["2025"] == pytest.approx(pv["capitalCost"] * CAPEX_FACTOR)
    assert capex["2035"] == pytest.approx(capex_at(pv, 2035, BASE) * CAPEX_FACTOR)
    assert capex["2050"] == pytest.approx(pv["capitalCost"] * pv["capexFloor"] * CAPEX_FACTOR)
    assert all(a >= b for a, b in zip(capex.values(), list(capex.values())[1:]))
    # a source without a trend, and every end-use technology, keep one number
    assert isinstance(techs["PWR_gas"]["capex"], float)
    assert all(
        not isinstance(t.get("capex"), dict)
        for tid, t in techs.items()
        if tid != "PWR_solar" and tid.startswith("USE_")
    )


def test_a_source_without_a_trend_is_the_same_model_as_before():
    flat = {**SUPPLY, "sources": [{**s, "capexTrend": 0} for s in SUPPLY["sources"]]}
    techs = {t["id"]: t for t in build_model_dict(demand_preset("medium"), flat)["technologies"]}
    assert techs["PWR_solar"]["capex"] == pytest.approx(SOURCES["solar"]["capitalCost"] * CAPEX_FACTOR)


def test_the_saved_parameters_show_the_base_and_the_horizon_cost():
    p = parameters(demand_preset("medium"), SUPPLY)
    rows = {t["id"]: t for t in p["technologies"]}
    pv = SOURCES["solar"]
    assert rows["PWR_solar"]["capex"] == pytest.approx(pv["capitalCost"] * 1e3)
    assert rows["PWR_solar"]["capexEnd"] == pytest.approx(pv["capitalCost"] * pv["capexFloor"] * 1e3)
    assert rows["PWR_gas"]["capexEnd"] is None


def test_a_dashboard_lcoe_matches_the_models_own_numbers_at_a_later_build_year():
    """The plant built in 2040 costs, in the solver's units, what the SI formula says (a unit slip would show here)."""
    model = build_model_dict(demand_preset("medium"), SUPPLY, "free")
    t = {x["id"]: x for x in model["technologies"]}["PWR_solar"]
    pv = SOURCES["solar"]
    r = SYS["discountRate"]
    annuity = sum((1 + r) ** -k for k in range(1, t["operating_life"] + 1))
    pj_per_gw = 31.536 * pv["capacityFactor"]
    total = (t["capex"]["2040"] + t["opex_fixed"] * annuity) / (annuity * pj_per_gw)  # M$/PJ
    usd_per_mwh = total * 1e6 / (1e15 / J_PER_MWH)
    assert math.isclose(usd_per_mwh, lcoe(pv, SYS, BASE, 2040)["lcoe"], rel_tol=1e-9)


def test_the_solver_accepts_a_cost_trend_and_a_cheaper_future_costs_no_more():
    """A real solve: the per-year capex loads, and falling prices can only lower the optimal cost."""
    d = demand_preset("medium")
    flat = {**SUPPLY, "sources": [{**s, "capexTrend": 0} for s in SUPPLY["sources"]]}
    costs = {}
    for name, supply in (("trend", SUPPLY), ("flat", flat)):
        model = build_model(d, supply, "free")
        status, _ = model.solve(solver_name="highs")
        assert status == "ok"
        costs[name] = summarize(model.solution, d, None)["objective"]
    assert costs["trend"] <= costs["flat"] * (1 + 1e-9)
    assert costs["trend"] < costs["flat"]  # PV and batteries are built, so their cheaper later years matter
