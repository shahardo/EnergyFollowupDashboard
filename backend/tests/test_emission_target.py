"""The run's emissions target, carbon dioxide removal (CDR) and the implied carbon price."""

from __future__ import annotations

import logging

import pytest

from energy_model import schema
from energy_model.data import demand_preset, supply_preset
from energy_model.lcoe import carbon_price_at, flat_carbon
from energy_model.osemosys import solve
from energy_model.osemosys.build import (
    CDR_IMPACT,
    CDR_TECH,
    KG_PER_MT,
    USD_PER_MUSD,
    build_model_dict,
    effective_system,
    history_until,
    target_path,
)
from energy_model.osemosys.params import parameters

logging.getLogger("linopy").setLevel(logging.WARNING)

DEMAND, POLICY = "medium", "declared"
BASE_YEAR, HORIZON = 2025, 2050


def pair() -> tuple[dict, dict]:
    return demand_preset(DEMAND), supply_preset(DEMAND, POLICY)


def net_mt(result: dict) -> dict[int, float]:
    return {e["year"]: e["co2"] / KG_PER_MT for e in result["emissions"]}


def cdr_mt(result: dict) -> dict[int, float]:
    """Mt of CO2 removed per year (positive numbers)."""
    return {e["year"]: -e["co2"] / KG_PER_MT for e in result["emissionsBySource"] if e["source"] == "cdr"}


@pytest.fixture(scope="module")
def plain() -> dict:
    return solve.run(*pair(), "free")


@pytest.fixture(scope="module")
def half() -> dict:
    return solve.run(*pair(), "free", system={"emissionTarget": 0.5})


@pytest.fixture(scope="module")
def net_zero() -> dict:
    return solve.run(*pair(), "free", system={"emissionTarget": 0.0})


def test_target_and_cdr_price_are_in_the_effective_system():
    base = effective_system(None, BASE_YEAR, HORIZON)
    assert base["emissionTarget"] is None
    assert carbon_price_at(base["cdrPrice"], 2040) == pytest.approx(0.1)  # $100/t
    over = effective_system(
        {"emissionTarget": 0.2, "cdrPrice": {"points": [{"year": 2030, "price": 0.3}]}}, BASE_YEAR, HORIZON
    )
    assert over["emissionTarget"] == 0.2 and carbon_price_at(over["cdrPrice"], 2045) == pytest.approx(0.3)


def test_the_model_has_cdr_only_with_a_target():
    d, s = pair()

    def model(system):
        return build_model_dict(d, s, "free", system)

    ids = lambda m: {t["id"] for t in m["technologies"]}  # noqa: E731
    assert CDR_TECH not in ids(model(None))
    assert CDR_TECH not in ids(model({"carbonPrice": flat_carbon(0.05, BASE_YEAR)}))  # removal is not paid by a price
    m = model({"emissionTarget": 0.5})
    assert CDR_TECH in ids(m) and {i["id"] for i in m["impacts"]} == {"CO2", CDR_IMPACT}
    assert {i["id"] for i in model(None)["impacts"]} == {"CO2"}
    mode = next(t for t in m["technologies"] if t["id"] == CDR_TECH)["operating_modes"][0]
    assert mode["emission_activity_ratio"] == {CDR_IMPACT: 1.0}
    assert all(v == pytest.approx(100.0) for v in mode["opex_variable"].values())  # M$/Mt = $/t
    # the carbon penalty is on CO2 only
    priced = model({"emissionTarget": 0.5, "carbonPrice": flat_carbon(0.05, BASE_YEAR)})["impacts"]
    assert "penalty" in next(i for i in priced if i["id"] == "CO2") and "penalty" not in next(
        i for i in priced if i["id"] == CDR_IMPACT
    )


def test_a_varying_cdr_price_reaches_the_model_year_by_year():
    d, s = pair()
    path = {"points": [{"year": 2030, "price": 0.2}, {"year": 2050, "price": 0.05}]}
    m = build_model_dict(d, s, "free", {"emissionTarget": 0.5, "cdrPrice": path})
    cost = next(t for t in m["technologies"] if t["id"] == CDR_TECH)["operating_modes"][0]["opex_variable"]
    assert (
        cost["2025"] == pytest.approx(200.0)
        and cost["2040"] == pytest.approx(125.0)
        and cost["2050"] == pytest.approx(50.0)
    )


def test_target_path_is_linear_from_the_history_years_and_not_in_them():
    years = list(range(BASE_YEAR, HORIZON + 1))
    path = target_path(80.0, 0.25, years)
    last = max(BASE_YEAR, history_until())
    assert min(path) == last + 1 and max(path) == HORIZON
    assert path[HORIZON] == pytest.approx(20.0)
    steps = [path[y] - path[y + 1] for y in range(last + 1, HORIZON)]
    assert max(steps) - min(steps) < 1e-9 and steps[0] > 0


def test_a_run_without_a_target_is_unchanged(plain):
    assert "emissionTarget" not in plain and not cdr_mt(plain)
    assert plain["status"] == "optimal"


def test_a_half_target_is_met_year_by_year_and_the_base_year_is_not_inflated(half, plain):
    t = half["emissionTarget"]
    assert t["target"] == 0.5
    assert t["baseCo2"] / KG_PER_MT == pytest.approx(net_mt(plain)[BASE_YEAR], rel=1e-3)  # no gaming of the base year
    net, caps = net_mt(half), {p["year"]: p["co2"] / KG_PER_MT for p in t["path"]}
    assert net[BASE_YEAR] == pytest.approx(net_mt(plain)[BASE_YEAR], rel=1e-3)
    assert all(net[y] <= cap * (1 + 1e-6) + 1e-6 for y, cap in caps.items())
    assert net[HORIZON] == pytest.approx(0.5 * t["baseCo2"] / KG_PER_MT, rel=1e-3)


def test_net_zero_is_feasible_with_cdr(net_zero):
    assert net_zero["status"] == "optimal"
    assert net_mt(net_zero)[HORIZON] == pytest.approx(0.0, abs=1e-3)
    assert cdr_mt(net_zero)[HORIZON] > 1.0  # the removal fills what the sources cannot cut


def test_the_implied_price_never_exceeds_the_cdr_price_and_equals_it_at_net_zero(half, net_zero):
    for result in (half, net_zero):
        prices = {p["year"]: p["price"] for p in result["emissionTarget"]["impliedPrice"]}
        assert all(0 <= v <= 0.1 * (1 + 1e-5) for v in prices.values())
    assert {p["year"]: p["price"] for p in net_zero["emissionTarget"]["impliedPrice"]}[HORIZON] == pytest.approx(
        0.1, rel=1e-3
    )


@pytest.fixture(scope="module")
def dear_cdr() -> dict:
    return solve.run(*pair(), "free", system={"emissionTarget": 0.0, "cdrPrice": flat_carbon(0.4, BASE_YEAR)})


def test_a_dearer_cdr_costs_more_is_used_less_and_raises_the_implied_price(net_zero, dear_cdr):
    assert dear_cdr["objective"] > net_zero["objective"]
    assert sum(cdr_mt(dear_cdr).values()) < sum(cdr_mt(net_zero).values())
    prices = [p["price"] for p in dear_cdr["emissionTarget"]["impliedPrice"]]
    assert max(prices) > 0.1  # the price follows the CDR price, not stuck at the default


def test_a_carbon_price_above_the_cdr_price_does_not_make_removal_a_profit():
    """The removal is not credited by the carbon price: with a price above its cost the model stays bounded."""
    r = solve.run(*pair(), "free", system={"emissionTarget": 0.0, "carbonPrice": flat_carbon(0.3, BASE_YEAR)})
    assert r["status"] == "optimal"
    assert net_mt(r)[HORIZON] == pytest.approx(0.0, abs=1e-3)
    assert 0 < sum(cdr_mt(r).values()) < 5 * net_mt(r)[BASE_YEAR] * HORIZON  # a finite amount, not a runaway


def test_the_implied_price_alone_gives_the_target_when_removal_is_not_needed():
    """With removal so dear that it is unused at the horizon, the implied price is a pure abatement price: charging
    it (a hair more, as the model is indifferent at the exact value) with no target gives the target's emissions or a
    little less."""
    d, s = pair()
    target = solve.run(d, s, "free", system={"emissionTarget": 0.5, "cdrPrice": flat_carbon(1.0, BASE_YEAR)})
    assert cdr_mt(target).get(HORIZON, 0.0) < 1e-6  # (a little is used in the first years, when builds cannot follow)
    points = [{"year": p["year"], "price": p["price"] * 1.02} for p in target["emissionTarget"]["impliedPrice"]]
    priced = solve.run(d, s, "free", system={"carbonPrice": {"points": points}})
    cap = target["emissionTarget"]["path"][-1]["co2"] / KG_PER_MT
    # The price path meets the target; it may beat it (the early years' higher prices build capacity that stays)
    assert 0.7 * cap <= net_mt(priced)[HORIZON] <= 1.02 * cap


def test_the_saved_parameters_hold_the_target_and_the_cdr_price():
    d, s = pair()
    p = parameters(d, s, "free", {"emissionTarget": 0.3})["system"]
    assert p["emissionTarget"] == 0.3 and p["cdrPrice"] == [pytest.approx(100.0)] * (HORIZON - BASE_YEAR + 1)
    assert any(t["id"] == CDR_TECH for t in parameters(d, s, "free", {"emissionTarget": 0.3})["technologies"])
    off = parameters(d, s, "free", None)["system"]
    assert off["emissionTarget"] is None and off["cdrPrice"] is None


def test_the_overrides_are_validated():
    ok = schema.SystemOverrides(emissionTarget=0.2, cdrPrice={"points": [{"year": 2030, "price": 0.1}]})
    assert ok.emissionTarget == 0.2
    for bad in (
        {"emissionTarget": -0.1},
        {"emissionTarget": 1.5},
        {"cdrPrice": {"points": [{"year": 2030, "price": -1}]}},
    ):
        with pytest.raises(ValueError):
            schema.SystemOverrides(**bad)


def test_the_price_conversion_matches_the_units():
    """$/kg -> M$/Mt is x1000 (= $/t): the unit step used for the CDR cost and the implied price."""
    assert KG_PER_MT / USD_PER_MUSD == 1000.0
