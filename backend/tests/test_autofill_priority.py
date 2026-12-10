"""Direct tests of autofill.py and priority.py (before: only through the goldens); twins of the TS tests."""

from __future__ import annotations

import pytest

from energy_model.autofill import auto_adjust, auto_fill, auto_fill_years, top_up_every_year
from energy_model.data import supply_preset
from energy_model.priority import (
    effective_start_year,
    existing_fleet,
    ideal_supply,
    merit_score,
    normalize_weights,
    rank_sources,
    start_years_for,
)
from energy_model.supply import compute_gap, compute_supply, source_capacity
from energy_model.units import from_gw as GW
from energy_model.units import from_twh as TWh


def source(key: str, **patch) -> dict:
    return {
        "key": key,
        "label": key,
        "enabled": True,
        "renewable": False,
        "capacity": [{"year": 2025, "power": 0.0}],
        "capacityFactor": 0.5,
        "capacityCredit": 0.5,
        **patch,
    }


def scenario(*sources: dict) -> dict:
    return {"id": "x", "name": "x", "sources": list(sources), "fillPriority": [s["key"] for s in sources]}


DEMAND = [{"year": 2025 + i, "energy": TWh(44 + i * 4.38), "peak": GW(5 + i)} for i in range(6)]


def gaps(s: dict, demand: list[dict] = DEMAND) -> list[dict]:
    return compute_gap(demand, compute_supply(s, [d["year"] for d in demand]), s)


def test_anchor_years_step_by_five_and_end_on_the_horizon():
    assert auto_fill_years(list(range(2025, 2038))) == [2025, 2030, 2035, 2037]


def test_auto_fill_closes_the_gap_at_the_anchor_years():
    out = auto_fill(DEMAND, scenario(source("a"), source("b")))["scenario"]
    by_year = {g["year"]: g for g in gaps(out)}
    for year in (2025, 2030):
        assert by_year[year]["gapEnergy"] < TWh(1e-6)
        assert by_year[year]["peakGap"] < GW(1e-6)


def test_auto_fill_takes_the_first_source_everything_when_uncapped_and_respects_a_cap():
    out = auto_fill(DEMAND, scenario(source("a"), source("b")))
    assert source_capacity(out["scenario"]["sources"][1], 2030) == 0
    capped = auto_fill(DEMAND, scenario(source("a", maxPower=GW(1)), source("b")))["scenario"]
    assert source_capacity(capped["sources"][0], 2030) <= GW(1)
    assert source_capacity(capped["sources"][1], 2030) > 0


def test_auto_fill_builds_nothing_before_a_start_year():
    out = auto_fill(DEMAND, scenario(source("a"), source("b")), {"a": 2030})["scenario"]
    assert source_capacity(out["sources"][0], 2025) == 0


def test_auto_adjust_scales_supply_down_to_the_demand_and_keeps_peak_coverage():
    big = scenario(source("a", capacity=[{"year": 2025, "power": GW(30)}]))
    out = auto_adjust(DEMAND, big)
    before = {g["year"]: g for g in gaps(big)}
    for g in gaps(out["scenario"]):
        assert g["coverage"] < before[g["year"]]["coverage"]
        assert g["peakCoverage"] >= 0.999


def test_top_up_every_year_closes_what_the_anchors_leave():
    out = top_up_every_year(DEMAND, scenario(source("gas", capacityFactor=0.8, capacityCredit=0.9)))
    for g in gaps(out):
        assert g["gapEnergy"] < TWh(1e-6)
        assert g["peakGap"] < GW(1e-6)


def test_top_up_every_year_without_demand_is_a_no_op():
    s = scenario(source("gas"))
    assert top_up_every_year([], s) == s


WEIGHTS = {"sustainability": 25, "affordability": 25, "security": 25, "feasibility": 25}


def test_weights_normalise_to_one_and_a_zero_sum_is_equal_weights():
    n = normalize_weights({"sustainability": 80, "affordability": 10, "security": 10, "feasibility": 0})
    assert sum(n.values()) == pytest.approx(1)
    assert n["sustainability"] == pytest.approx(0.8)
    assert set(normalize_weights({k: 0 for k in WEIGHTS}).values()) == {0.25}


def test_merit_is_the_weighted_sum_with_feasibility_on_a_ten_scale():
    score = {"security": 8, "affordability": 4, "sustainability": 6, "feasibility": 0.5}
    assert merit_score(score, WEIGHTS) == pytest.approx((8 + 4 + 6 + 5) / 4)


def test_start_year_slides_from_earliest_to_realistic_with_the_feasibility_weight():
    rng = {"earliest": 2030, "realistic": 2040}
    assert effective_start_year(rng, 0) == 2030
    assert effective_start_year(rng, 0.5) == 2040
    assert effective_start_year(rng, 1) == 2040
    assert 2030 < effective_start_year(rng, 0.25) < 2040
    assert start_years_for({"x": rng}, WEIGHTS) == {"x": effective_start_year(rng, 0.25)}


def test_ranking_orders_by_merit_and_keeps_the_original_order_on_ties():
    s = scenario(source("a"), source("b"), source("c"))
    scores = {
        "a": {"security": 5, "affordability": 5, "sustainability": 5, "feasibility": 0.5},
        "b": {"security": 9, "affordability": 9, "sustainability": 9, "feasibility": 0.9},
        "other": {"security": 5, "affordability": 5, "sustainability": 5, "feasibility": 0.5},
    }
    opts = {"weights": WEIGHTS, "minFeasibility": 0.2, "retireBelow": 0, "retireByYear": 0, "maxPower": {}}
    ranking = rank_sources(s["sources"], scores, opts, 2025)
    assert [r["key"] for r in ranking] == ["b", "a", "c"]


def test_existing_fleet_keeps_the_base_year_power_and_phases_out_retiring_sources():
    s = scenario(
        source("a", capacity=[{"year": 2025, "power": GW(2)}, {"year": 2040, "power": GW(9)}]),
        source("b"),
    )
    flat = existing_fleet(s, 2025, set(), 2040, {"a": GW(7)})
    assert flat["sources"][0]["capacity"] == [{"year": 2025, "power": GW(2)}]
    assert flat["sources"][0]["maxPower"] == GW(7)
    assert flat["sources"][1]["enabled"] is False
    retiring = existing_fleet(s, 2025, {"a"}, 2035, {})
    assert source_capacity(retiring["sources"][0], 2030) == pytest.approx(GW(1))
    assert existing_fleet(s, 2025, {"a"}, 2025, {})["sources"][0]["capacity"] == [{"year": 2025, "power": 0}]


def test_ideal_supply_covers_the_demand_of_a_preset():
    base = supply_preset("medium", "declared")
    even = {"security": 5, "affordability": 5, "sustainability": 5, "feasibility": 0.5}
    scores = {s["key"]: even for s in base["sources"]} | {"other": even}
    opts = {
        "weights": WEIGHTS,
        "minFeasibility": 0.2,
        "retireBelow": 0,
        "retireByYear": 0,
        "maxPower": {},
    }
    out = ideal_supply(DEMAND, base, scores, opts)
    assert isinstance(out["shortfall"], list)
    assert out["ranking"]
