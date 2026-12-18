"""LCOE of the supply sources (docs/OPTIMISE-ASSUMPTIONS-PLAN.md section 3): definition, and agreement with the model
the solver is given (units at the boundary). Parity with the TS engine is in test_goldens.py."""

from __future__ import annotations

import math

import pytest

from energy_model.data import catalog, demand_preset, supply_preset
from energy_model.lcoe import (
    break_even_carbon,
    capex_at,
    carbon_price_at,
    default_system,
    flat_carbon,
    lcoe,
    lcoe_table,
    running_cost,
)
from energy_model.osemosys.build import PJ_PER_GW_YEAR, build_model_dict
from energy_model.units import J_PER_MWH, SECONDS_PER_YEAR

BASE = 2025
SYS = default_system(BASE)
SUPPLY = supply_preset("medium", "declared")
SOURCES = {s["key"]: s for s in SUPPLY["sources"]}
RISING = {"points": [{"year": 2030, "price": 0.025}, {"year": 2050, "price": 0.15}]}


def with_carbon(path: dict) -> dict:
    return {**SYS, "carbonPrice": path}


def textbook(s: dict, system: dict, price: float, year: int) -> float:
    r, n = system["discountRate"], s["operatingLife"]
    crf = r / (1 - (1 + r) ** -n)
    fuel = system["fuelPrices"].get(s.get("inputFuel"), 0) / (s.get("efficiency") or 1) if s.get("inputFuel") else 0
    per_w = (capex_at(s, year, BASE) * crf + (s.get("fixedCost") or 0)) / (SECONDS_PER_YEAR * s["capacityFactor"])
    return (per_w + (s.get("variableCost") or 0) + fuel + (s.get("emissionFactor") or 0) * price) * J_PER_MWH


def test_carbon_price_path():
    assert carbon_price_at(RISING, 2029) == 0
    assert math.isclose(carbon_price_at(RISING, 2040), 0.0875)
    assert carbon_price_at(RISING, 2080) == 0.15


def test_hand_computed_fixture():
    s = {**SOURCES["wind"], "capitalCost": 1, "fixedCost": 0.02, "capacityFactor": 0.5, "operatingLife": 20}
    s = {**s, "variableCost": 0, "emissionFactor": 0, "capexTrend": 0}
    s.pop("inputFuel", None)
    annuity = sum(1.05**-t for t in range(1, 21))
    expected = (1 + 0.02 * annuity) / (annuity * SECONDS_PER_YEAR * 0.5) * J_PER_MWH
    assert math.isclose(lcoe(s, SYS, BASE, 2030)["lcoe"], expected, rel_tol=1e-12)


@pytest.mark.parametrize("price", [0, 0.05, 0.2])
def test_flat_path_equals_the_textbook_form(price):
    system = with_carbon(flat_carbon(price, BASE))
    for s in SUPPLY["sources"]:
        res = lcoe(s, system, BASE)
        if res is None:
            continue
        assert math.isclose(res["lcoe"], textbook(s, system, price, res["buildYear"]), rel_tol=1e-9), s["key"]
        assert math.isclose(sum(res["parts"].values()), res["lcoe"], rel_tol=1e-12)


def test_worked_example_values():
    assert round(lcoe(SOURCES["gas"], SYS, BASE)["lcoe"], 0) == 63
    assert round(lcoe(SOURCES["nuclear"], SYS, BASE)["lcoe"], 0) == 72
    assert round(running_cost(SOURCES["gas"], SYS, 2035)) == 44


def test_rising_path_and_held_flat_tail():
    gas = SOURCES["gas"]
    at = lambda c, y=2035: lcoe(gas, with_carbon(c), BASE, y)["lcoe"]  # noqa: E731
    assert at(flat_carbon(0.025, 2030)) < at(RISING) < at(flat_carbon(0.15, 2030))
    assert at(RISING, 2030) < at(RISING, 2035) < at(RISING, 2040)
    extended = {"points": [*RISING["points"], {"year": 2120, "price": 0.15}]}
    assert math.isclose(at(RISING), at(extended), rel_tol=1e-12)


def test_break_even():
    gas, nuclear = SOURCES["gas"], SOURCES["nuclear"]
    be = break_even_carbon(nuclear, gas, SYS, BASE)
    assert 0.010 < be < 0.040
    s = with_carbon(flat_carbon(be, 2035))
    assert abs(lcoe(nuclear, s, BASE, 2035)["lcoe"] - lcoe(gas, s, BASE, 2035)["lcoe"]) < 1e-6
    assert break_even_carbon(gas, nuclear, SYS, BASE) is None
    assert break_even_carbon(SOURCES["solar"], gas, SYS, BASE) is None


def test_table():
    outputs = {s["key"]: s.get("output") for s in catalog()["sources"]}
    rows = {r["key"]: r for r in lcoe_table(SUPPLY, SYS, BASE, outputs)}
    assert rows["storage"]["unavailable"] == "noEnergy"
    assert rows["hydrogenGreen"]["unavailable"] == "electricity"
    assert rows["nuclear"]["breakEven"] > 0
    assert rows["gas"]["breakEven"] == 0 and rows["solar"]["breakEven"] == 0 and "breakEven" not in rows["coal"]


@pytest.mark.parametrize("carbon", [0.0, 0.05])
def test_lcoe_equals_the_one_computed_from_the_models_own_parameters(carbon):
    """A unit slip between the SI formula and what the solver is given (PJ / GW / $M) would show up here."""
    demand = demand_preset("medium")
    model = build_model_dict(demand, SUPPLY, "free")
    penalty = carbon * 1e9 / 1e6  # $/kg → M$/Mt
    model["impacts"] = [{"id": "CO2", "penalty": penalty}]
    techs = {t["id"]: t for t in model["technologies"]}
    system = with_carbon(flat_carbon(carbon, BASE))
    r = system["discountRate"]
    checked = 0
    for cat in catalog()["sources"]:
        src = SOURCES[cat["key"]]
        res = lcoe(src, system, BASE)
        if res is None:
            continue
        t = techs[cat["technology"]]
        mode = t["operating_modes"][0]
        fuel_in = sum(
            v * system["fuelPrices"].get(c, 0) * 1e9 for c, v in (mode.get("input_activity_ratio") or {}).items()
        )  # M$/PJ of output: ratio × fuel price ($/GJ = M$/PJ)
        n = t["operating_life"]
        annuity = sum((1 + r) ** -k for k in range(1, n + 1))
        pj_per_gw = PJ_PER_GW_YEAR * src["capacityFactor"]
        emission = (mode.get("emission_activity_ratio") or {}).get("CO2", 0.0)  # Mt/PJ
        per_pj = mode.get("opex_variable", 0.0) + fuel_in + emission * penalty  # M$/PJ
        capex = (
            t["capex"][str(res["buildYear"])] if isinstance(t["capex"], dict) else t["capex"]
        )  # follows the build year
        total = (capex + t["opex_fixed"] * annuity) / (annuity * pj_per_gw) + per_pj  # M$/PJ
        usd_per_mwh = total * 1e6 / (1e15 / J_PER_MWH)
        assert math.isclose(usd_per_mwh, res["lcoe"], rel_tol=1e-9), cat["key"]
        checked += 1
    assert checked >= 15
