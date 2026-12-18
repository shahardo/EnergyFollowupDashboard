"""Model assumptions, phase 2: the run's system overrides (discount rate, reserve margin, carbon price path, fuel
prices) reach the model, its saved parameters and the solver's cost accounting (docs/OPTIMISE-ASSUMPTIONS-PLAN.md)."""

from __future__ import annotations

import logging

import pytest

from energy_model import schema
from energy_model.data import catalog, demand_preset, supply_preset
from energy_model.lcoe import break_even_carbon, carbon_price_at, flat_carbon
from energy_model.osemosys.build import (
    KG_PER_MT,
    USD_PER_MUSD,
    build_model,
    build_model_dict,
    effective_system,
    energy_system,
)
from energy_model.osemosys.params import parameters
from energy_model.osemosys.solve import summarize
from energy_model.units import J_PER_M3_GAS, M3_PER_BCM

from .test_api import make_client, pair

logging.getLogger("linopy").setLevel(logging.WARNING)

RISING = {"points": [{"year": 2030, "price": 0.025}, {"year": 2050, "price": 0.15}]}


def region() -> str:
    return energy_system()["region"]


def test_effective_system_is_the_sample_unless_overridden():
    es = energy_system()
    base = effective_system(None, 2025)
    assert base["discountRate"] == es["discountRate"] and base["reserveMargin"] == es["reserveMargin"]
    assert base["carbonPrice"] == flat_carbon(es.get("emissionPenalty") or 0.0, 2025)
    assert base["fuelPrices"]["NaturalGas"] == next(
        f["price"] for f in es["fuelImports"] if f["commodity"] == "NaturalGas"
    )
    over = effective_system(
        {
            "discountRate": 0.08,
            "reserveMargin": 1.3,
            "carbonPrice": RISING,
            "fuelPrices": {"NaturalGas": 1e-8, "Nope": 1},
        },
        2025,
    )
    assert over["discountRate"] == 0.08 and over["reserveMargin"] == 1.3 and over["carbonPrice"] == RISING
    assert over["fuelPrices"]["NaturalGas"] == 1e-8 and "Nope" not in over["fuelPrices"]
    assert over["fuelPrices"]["Coal"] == base["fuelPrices"]["Coal"]  # the others keep the sample


def test_a_horizon_fuel_price_is_a_linear_path_per_model_year():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    p0 = effective_system(None, 2025, 2050)["fuelPrices"]["NaturalGas"]
    # without a horizon year, or with an end price equal to the start, the price is flat (the old scalar)
    assert effective_system({"fuelPricesEnd": {"NaturalGas": 2 * p0}}, 2025)["fuelPaths"] == {}
    assert effective_system({"fuelPricesEnd": {"NaturalGas": p0}}, 2025, 2050)["fuelPaths"] == {}
    assert effective_system({"fuelPricesEnd": {"Nope": 1}}, 2025, 2050)["fuelPaths"] == {}
    sysd = {"fuelPricesEnd": {"NaturalGas": 2 * p0}}
    eff = effective_system(sysd, 2025, 2050)
    assert eff["fuelPaths"]["NaturalGas"]["points"] == [{"year": 2025, "price": p0}, {"year": 2050, "price": 2 * p0}]
    m = build_model_dict(d, s, "free", sysd)
    cost = next(t for t in m["technologies"] if t["id"] == "IMP_NaturalGas")["operating_modes"][0]["opex_variable"]
    to_musd_pj = 1e15 / 1e6
    assert cost["2025"] == pytest.approx(p0 * to_musd_pj)
    assert cost["2050"] == pytest.approx(2 * p0 * to_musd_pj)
    assert cost["2037"] == pytest.approx(p0 * (1 + 12 / 25) * to_musd_pj)
    # the other fuels stay a single number, and the saved parameters show both ends
    coal = next(t for t in m["technologies"] if t["id"] == "IMP_Coal")["operating_modes"][0]["opex_variable"]
    assert isinstance(coal, float)
    fuels = {f["commodity"]: f for f in parameters(d, s, "free", sysd)["fuels"]}
    assert fuels["NaturalGas"]["price"] == pytest.approx(p0 * 1e9)
    assert fuels["NaturalGas"]["priceEnd"] == pytest.approx(2 * p0 * 1e9)
    assert fuels["Coal"]["priceEnd"] is None


def test_no_overrides_is_the_same_model_as_before():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    assert build_model_dict(d, s) == build_model_dict(d, s, "free", {})
    # a zero carbon price adds no penalty, as before
    assert build_model_dict(d, s)["impacts"] == [{"id": "CO2"}]
    assert build_model_dict(d, s, "free", {"carbonPrice": {"points": []}})["impacts"] == [{"id": "CO2"}]


def test_flat_carbon_path_gives_the_old_scalar_numbers_every_year():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    m = build_model_dict(d, s, "free", {"carbonPrice": flat_carbon(0.05, 2025)})
    penalty = m["impacts"][0]["penalty"][region()]
    assert list(penalty) == [str(y) for y in m["time_definition"]["years"]]
    assert all(v == 0.05 * KG_PER_MT / USD_PER_MUSD for v in penalty.values())  # exactly the old expression
    assert penalty["2030"] == pytest.approx(50.0)  # $/t


def test_rising_carbon_path_reaches_the_model_year_by_year():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    m = build_model_dict(d, s, "free", {"carbonPrice": RISING})
    penalty = m["impacts"][0]["penalty"][region()]
    assert penalty["2029"] == 0 and penalty["2030"] == pytest.approx(25) and penalty["2050"] == pytest.approx(150)
    assert penalty["2040"] == pytest.approx(87.5) and len(set(penalty.values())) > 10
    for y, v in penalty.items():
        assert v == pytest.approx(carbon_price_at(RISING, int(y)) * 1000)


def test_discount_reserve_and_fuel_price_overrides_reach_the_model():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    base = build_model_dict(d, s)
    m = build_model_dict(d, s, "free", {"discountRate": 0.08, "reserveMargin": 1.3, "fuelPrices": {"NaturalGas": 1e-8}})
    assert m["discount_rate"] == 0.08 and base["discount_rate"] == energy_system()["discountRate"]
    assert m["reserve_margin"][str(d["horizonYear"])] == pytest.approx(1.3)
    gas = next(t for t in m["technologies"] if t["id"] == "IMP_NaturalGas")
    assert gas["operating_modes"][0]["opex_variable"] == pytest.approx(1e-8 * 1e15 / 1e6)
    coal_base = next(t for t in base["technologies"] if t["id"] == "IMP_Coal")
    assert next(t for t in m["technologies"] if t["id"] == "IMP_Coal") == coal_base


def test_gas_limits_reach_only_the_natural_gas_import():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    base = build_model_dict(d, s)
    gas0 = next(t for t in base["technologies"] if t["id"] == "IMP_NaturalGas")
    assert "activity_total_max" not in gas0 and "activity_annual_max" not in gas0
    assert effective_system(None)["gasAnnualMax"] is None and effective_system(None)["gasTotalMax"] is None

    system = {"gasAnnualMax": 10 * M3_PER_BCM, "gasTotalMax": 300 * M3_PER_BCM}
    assert effective_system(system)["gasAnnualMax"] == 10 * M3_PER_BCM
    m = build_model_dict(d, s, "free", system)
    gas = next(t for t in m["technologies"] if t["id"] == "IMP_NaturalGas")
    pj_per_bcm = M3_PER_BCM * J_PER_M3_GAS / 1e15
    assert all(v == pytest.approx(10 * pj_per_bcm) for v in gas["activity_annual_max"].values())
    assert gas["activity_total_max"] == {region(): pytest.approx(300 * pj_per_bcm)}
    # every other technology is the same as without limits (LNG is a separate, unlimited import)
    others = {t["id"]: t for t in m["technologies"] if t["id"] != "IMP_NaturalGas"}
    assert others == {t["id"]: t for t in base["technologies"] if t["id"] != "IMP_NaturalGas"}
    # a total only: no annual cap is written
    only_total = build_model_dict(d, s, "free", {"gasTotalMax": 300 * M3_PER_BCM})
    g = next(t for t in only_total["technologies"] if t["id"] == "IMP_NaturalGas")
    assert "activity_annual_max" not in g and "activity_total_max" in g


def test_gas_limits_are_saved_in_the_parameters_in_bcm_and_exported():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    system = {"gasAnnualMax": 12.5 * M3_PER_BCM, "gasTotalMax": 350 * M3_PER_BCM}
    p = parameters(d, s, "free", system)
    assert p["system"]["gasAnnualMax"] == pytest.approx(12.5) and p["system"]["gasTotalMax"] == pytest.approx(350)
    plain = parameters(d, s, "free")["system"]
    assert plain["gasAnnualMax"] is None and plain["gasTotalMax"] is None
    gas = next(t for t in p["technologies"] if t["id"] == "IMP_NaturalGas")
    assert gas["activityMax"] is not None


def test_gas_limits_are_in_the_exported_model(tmp_path):
    import yaml

    from energy_model.osemosys.export import export

    path = export("medium", "declared", tmp_path, "free", {"gasTotalMax": 300 * M3_PER_BCM})
    gas = next(
        t for t in yaml.safe_load(path.read_text(encoding="utf-8"))["technologies"] if t["id"] == "IMP_NaturalGas"
    )
    assert gas["activity_total_max"][region()] == pytest.approx(300 * M3_PER_BCM * J_PER_M3_GAS / 1e15)


def test_saved_parameters_hold_the_effective_values():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    system = {"discountRate": 0.07, "reserveMargin": 1.5, "carbonPrice": RISING, "fuelPrices": {"Coal": 5e-9}}
    p = parameters(d, s, "free", system)
    years = p["system"]["years"]
    assert p["system"]["discountRate"] == 0.07 and p["system"]["reserveMargin"] == pytest.approx(1.5)
    assert len(p["system"]["carbonPrice"]) == len(years)
    assert p["system"]["carbonPrice"][years.index(2040)] == pytest.approx(87.5)
    assert next(f for f in p["fuels"] if f["commodity"] == "Coal")["price"] == pytest.approx(5.0)  # $/GJ
    plain = parameters(d, s, "free")
    assert plain["system"]["carbonPrice"] == [0.0] * len(years)


def test_overrides_are_validated():
    ok = schema.SystemOverrides.model_validate(
        {"discountRate": 0.05, "carbonPrice": RISING, "fuelPrices": {"Coal": 1e-9}}
    )
    assert ok.discountRate == 0.05
    assert schema.SystemOverrides.model_validate({"gasAnnualMax": 1e10, "gasTotalMax": 5e11}).gasTotalMax == 5e11
    bad = [
        {"discountRate": 0.5},
        {"discountRate": -0.01},
        {"reserveMargin": 0.9},
        {"reserveMargin": 3.5},
        {"carbonPrice": {"points": [{"year": 2030, "price": -1}]}},
        {"carbonPrice": {"points": [{"year": 2030, "price": float("inf")}]}},
        {"carbonPrice": {"points": [{"year": 2040, "price": 0.1}, {"year": 2030, "price": 0.1}]}},
        {"carbonPrice": {"points": [{"year": 2030, "price": 0.1}, {"year": 2030, "price": 0.2}]}},
        {"carbonPrice": {"points": [{"year": 1900, "price": 0.1}]}},
        {"fuelPrices": {"Coal": -1}},
        {"gasAnnualMax": -1},
        {"gasTotalMax": float("inf")},
    ]
    for body in bad:
        with pytest.raises(ValueError):
            schema.SystemOverrides.model_validate(body)


def test_bad_overrides_are_a_422_and_good_ones_are_saved_with_the_run(tmp_path):
    with make_client(tmp_path) as c:
        for system in ({"discountRate": 0.9}, {"fuelPrices": {"Unobtainium": 1e-9}}):
            r = c.post("/api/osemosys/runs", json={**pair(), "system": system})
            assert r.status_code == 422, system
        assert not (tmp_path / "state" / "runs").exists() or not list((tmp_path / "state" / "runs").glob("*.json"))
        run = c.post(
            "/api/osemosys/runs",
            json={**pair(), "system": {"carbonPrice": RISING, "discountRate": 0.06, "gasTotalMax": 4e11}},
        ).json()
        c.post(f"/api/osemosys/runs/{run['id']}/cancel")  # only the saved request and parameters are checked here
        params = c.get(f"/api/osemosys/runs/{run['id']}/parameters").json()
        assert params["system"]["discountRate"] == 0.06
        assert max(params["system"]["carbonPrice"]) == pytest.approx(150)
        assert params["system"]["gasTotalMax"] == pytest.approx(400) and params["system"]["gasAnnualMax"] is None
        stored = c.app.state.store.get_run(run["id"])["request"]
        assert stored["system"]["carbonPrice"]["points"][1] == {"year": 2050, "price": 0.15}
        assert stored["system"]["gasTotalMax"] == 4e11
        # a run without overrides stores none (the stored request stays as it was before this field)
        plain = c.post("/api/osemosys/runs", json=pair()).json()
        c.post(f"/api/osemosys/runs/{plain['id']}/cancel")
        assert "system" not in c.app.state.store.get_run(plain["id"])["request"]


def _solve(demand: dict, supply: dict, system: dict | None):
    """Builds and solves in-process; returns the solver's model and the dashboard-side summary."""
    model = build_model(demand, supply, "free", system)
    status, _ = model.solve(solver_name="highs")
    assert status == "ok"
    return model, summarize(model.solution, demand, system)


def test_carbon_price_flips_nuclear_and_the_cost_is_split_from_the_carbon_charge():
    """Behavioural check against the real solver: nuclear is not built at carbon 0, is built well above its break-even
    against gas, and not well below it. The margins are wide on purpose (the solver also values firm capacity), so this
    checks the direction, not the exact crossing. Also: objective + carbonCharge = the solver's total objective."""
    d = demand_preset("medium")
    s = supply_preset("medium", "declared")
    for src in s["sources"]:
        if src["key"] == "nuclear":
            src["enabled"] = True
    by_key = {x["key"]: x for x in s["sources"]}
    base_year = d["baseYear"]
    system = {
        "discountRate": energy_system()["discountRate"],
        "fuelPrices": {f["commodity"]: f["price"] for f in energy_system()["fuelImports"]},
        "carbonPrice": flat_carbon(0.0, base_year),
    }
    be = break_even_carbon(by_key["nuclear"], by_key["gas"], system, base_year)
    assert be is not None and 0.005 < be < 0.1  # about $20/t on the sample values

    def nuclear_2050(summary: dict) -> float:
        return next(c["power"] for c in summary["capacity"] if c["source"] == "nuclear" and c["year"] == 2050) / 1e9

    m0, r0 = _solve(d, s, None)
    assert nuclear_2050(r0) < 0.05 and r0["carbonCharge"] == 0
    assert r0["objective"] == pytest.approx(float(m0.objective) * USD_PER_MUSD, rel=1e-9)

    _, low = _solve(d, s, {"carbonPrice": flat_carbon(0.4 * be, base_year)})
    assert nuclear_2050(low) < 0.05

    m_hi, high = _solve(d, s, {"carbonPrice": flat_carbon(2.5 * be, base_year)})
    assert nuclear_2050(high) > 0.1  # built (build rate and the other firm sources keep it well under its potential)
    assert high["carbonCharge"] > 0
    # the reported cost leaves the carbon charge out, and the two add up to what the solver minimised
    assert high["objective"] + high["carbonCharge"] == pytest.approx(float(m_hi.objective) * USD_PER_MUSD, rel=1e-9)
    assert sum(c["discountedCost"] for c in high["cost"]) == pytest.approx(high["objective"], rel=1e-9)
    assert high["emissions"][-1]["co2"] < r0["emissions"][-1]["co2"]  # and the price cuts emissions


def test_gas_limits_bind_in_a_real_solve():
    """With the sample values the model burns about 530 BCM of natural gas over 2025..2050, at most ~22 BCM a year.
    A 20 BCM/y cap and a 480 BCM total keep every year and the sum within the limits, and both bind (gas is cheaper
    than what replaces it), so the solver rations the reserve."""
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    _, r = _solve(d, s, {"gasAnnualMax": 20 * M3_PER_BCM, "gasTotalMax": 480 * M3_PER_BCM})
    bcm = {p["year"]: p["fuelImport"] / J_PER_M3_GAS / M3_PER_BCM for p in r["production"] if p["source"] == "gas"}
    assert max(bcm.values()) <= 20 * (1 + 1e-6)
    assert sum(bcm.values()) <= 480 * (1 + 1e-6)
    assert sum(bcm.values()) >= 0.99 * 480  # the reserve is used up: the limit binds
    # direct use (gas boilers) comes out of the same import: the total includes it, so power gets the rest


def test_catalog_has_nuclear_and_gas():
    assert {"nuclear", "gas"} <= {s["key"] for s in catalog()["sources"]}
