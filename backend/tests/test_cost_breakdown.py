"""The result's cost breakdown by component (capital, fixed, variable, fuel, salvage, carbon) against the solver's own
yearly cost, on a real solve."""

from __future__ import annotations

import logging

import pytest

from energy_model.data import demand_preset, supply_preset
from energy_model.lcoe import flat_carbon
from energy_model.osemosys.build import build_model
from energy_model.osemosys.solve import summarize

logging.getLogger("linopy").setLevel(logging.WARNING)

PARTS = ("capital", "fixed", "variable", "fuel", "salvage")


@pytest.fixture(scope="module")
def result() -> dict:
    d = demand_preset("medium")
    system = {"carbonPrice": flat_carbon(0.05, d["baseYear"])}
    model = build_model(d, supply_preset("medium", "declared"), "free", system)
    status, _ = model.solve(solver_name="highs")
    assert status == "ok"
    return summarize(model.solution, d, system)


def test_the_components_add_up_to_each_years_cost_without_the_carbon_charge(result):
    cost = {c["year"]: c["discountedCost"] for c in result["cost"]}
    rows = result["costBreakdown"]
    assert [r["year"] for r in rows] == result["years"]
    for r in rows:
        assert sum(r[k] for k in PARTS) == pytest.approx(cost[r["year"]], rel=1e-9, abs=1.0), r["year"]
    assert sum(sum(r[k] for k in PARTS) for r in rows) == pytest.approx(result["objective"], rel=1e-9)


def test_the_carbon_component_is_the_runs_carbon_charge(result):
    assert sum(r["carbon"] for r in result["costBreakdown"]) == pytest.approx(result["carbonCharge"], rel=1e-9)
    assert result["carbonCharge"] > 0


def test_each_component_has_the_expected_sign_and_timing(result):
    rows = {r["year"]: r for r in result["costBreakdown"]}
    first, last = rows[result["years"][0]], rows[result["years"][-1]]
    assert first["capital"] < 1e4  # the base year is the existing fleet: nothing is built (a few $ of solver noise)
    assert all(r["capital"] >= 0 and r["fixed"] >= 0 and r["variable"] >= 0 and r["fuel"] >= 0 for r in rows.values())
    assert all(r["salvage"] <= 0 for r in rows.values())  # a credit
    assert last["salvage"] < 0 < last["capital"]  # plants built late outlive the horizon: part of the cost returns
    assert first["fuel"] > 0 and first["fixed"] > 0
