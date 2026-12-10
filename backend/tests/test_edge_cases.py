"""Edge cases of both engines (twin of src/model/edgeCases.test.ts): rounding, empty inputs, zero divisors, copies."""

from __future__ import annotations

import copy
import math

import pytest
from pydantic import ValidationError

from energy_model import schema
from energy_model.core import lerp_series, round_edited_power, round_power, round_up_power
from energy_model.data import catalog, demand_preset, plan_presets, supply_preset
from energy_model.demand import peak_from_energy, series_at
from energy_model.fuel import factor_of, source_gas_volume, source_primary_energy
from energy_model.lcoe import lcoe, running_cost
from energy_model.priority import ideal_supply
from energy_model.supply import scale_capacity_from
from energy_model.units import from_gw as GW

MW = 1e6


def test_rounding_gives_positive_zero():
    for v in (0.0, -1.0, -0.4):
        assert math.copysign(1, round_up_power(v)) == 1
        assert math.copysign(1, round_power(v)) == 1
        assert math.copysign(1, round_edited_power(v)) == 1


def test_mw_scale_sources_keep_their_size_when_edited():
    assert round_edited_power(7 * MW) == pytest.approx(7 * MW)
    assert round_edited_power(4 * MW) == pytest.approx(4 * MW)
    assert round_edited_power(GW(1.234)) == pytest.approx(GW(1.23))
    pts = [{"year": 2025, "power": 3 * MW}, {"year": 2030, "power": 4 * MW}, {"year": 2050, "power": 6 * MW}]
    out = scale_capacity_from(pts, 2030, 2050, 24 * MW)
    assert [round(p["power"] / MW) for p in out] == [3, 16, 24]


def test_series_at_of_an_empty_series_is_zero():
    assert series_at([], 2030, "electricity") == 0.0


def test_an_unsorted_demand_series_is_refused_and_a_sorted_one_is_not():
    data = demand_preset("medium")
    assert schema.DemandScenario.model_validate(data)
    bad = copy.deepcopy(data)
    sector = next(s for s in bad["sectors"] if s.get("series"))
    sector["series"] = list(reversed(sector["series"]))
    with pytest.raises(ValidationError):
        schema.DemandScenario.model_validate(bad)


def test_a_growth_rate_of_minus_one_or_less_is_refused():
    bad = copy.deepcopy(demand_preset("medium"))
    bad["sectors"][0]["growthRate"] = -1.5
    with pytest.raises(ValidationError):
        schema.DemandScenario.model_validate(bad)


def test_a_load_factor_of_zero_gives_zero_peak():
    assert peak_from_energy(1e18, 0) == 0.0
    assert peak_from_energy(1e18, -1) == 0.0


def test_an_efficiency_of_zero_gives_no_primary_energy_or_gas():
    f = {**factor_of("gas"), "efficiency": 0}
    assert source_primary_energy(f, 1e15) == 0.0
    assert source_gas_volume(f, 1e15) == 0.0


def test_a_fuel_burning_source_with_zero_efficiency_has_no_lcoe():
    gas = next(s for s in supply_preset("medium", "declared")["sources"] if s["key"] == "gas")
    gas = {**gas, "efficiency": 0}
    system = {
        "discountRate": 0.07,
        "carbonPrice": {"points": []},
        "fuelPrices": {"NaturalGas": 1e-8},
    }
    assert lcoe(gas, system, 2025) is None
    cost = running_cost(gas, system, 2030)
    assert cost is None or math.isfinite(cost)


def test_ideal_supply_without_demand_years_uses_the_first_capacity_year():
    scenario = supply_preset("medium", "declared")
    even = {"security": 5, "affordability": 5, "sustainability": 5, "feasibility": 0.5}
    scores = {s["key"]: even for s in scenario["sources"]} | {"other": even}
    opts = {
        "weights": {"sustainability": 0.25, "affordability": 0.25, "security": 0.25, "feasibility": 0.25},
        "minFeasibility": 0.2,
        "retireBelow": 0,
        "retireByYear": 0,
        "maxPower": {},
    }
    assert ideal_supply([], scenario, scores, opts)["shortfall"] == []


def test_data_helpers_return_copies():
    cat = catalog()
    cat["sources"][0]["key"] = "changed"
    assert catalog()["sources"][0]["key"] != "changed"
    plans = plan_presets()
    plans["declared"]["solar"]["slope"] = -1
    assert plan_presets()["declared"]["solar"]["slope"] != -1


def test_lerp_series_matches_the_ts_twin():
    pts = [{"year": 2030, "v": 10}, {"year": 2040, "v": 20}, {"year": 2040, "v": 30}, {"year": 2050, "v": 50}]
    assert [lerp_series(pts, y, "v") for y in (2035, 2030, 2040, 2045, 2060, 2020)] == [15, 10, 20, 40, 50, 10]
    assert lerp_series(pts, 2020, "v", "zero") == 0
    assert lerp_series(pts, 2030, "v", "zero") == 10
    assert lerp_series([], 2030, "v") == 0
