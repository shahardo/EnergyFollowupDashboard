"""בדיקות יחידה של המנוע (חלק מהמקרים של src/model/*.test.ts); השאר מכוסה בקובצי הייחוס."""

from __future__ import annotations

import math

import pytest

from energy_model.core import SECONDS_PER_YEAR, js_round, linear_share, round2, round_power, round_up_power, year_range
from energy_model.data import plan_presets, supply_preset
from energy_model.demand import (
    apply_measures,
    peak_from_energy,
    sector_energy,
    sector_total_energy,
    series_at,
    sub_fuel_share,
)
from energy_model.jsjson import js_number, stringify
from energy_model.plan import (
    fill_gas,
    fill_missing_rules,
    fuel_rules_of,
    fuel_shares,
    plan_supply,
    refill_gas,
    rule_capacity,
    rules_from_plan_params,
    with_plan_params,
)
from energy_model.supply import interpolate_capacity, scale_capacity_from, set_capacity_at, source_capacity
from energy_model.units import from_gw as GW
from energy_model.units import from_twh as TWh
from energy_model.units import to_twh

SECTOR = {
    "key": "x",
    "label": "x",
    "baseEnergy": TWh(10),
    "growthRate": 0.02,
    "curve": "exp",
    "efficiencyRate": 0,
    "loadFactor": 0.5,
}


def twh(s, y):
    return to_twh(sector_energy(s, y, 2025, 2050))


def test_math():
    assert year_range(2025, 2027) == [2025, 2026, 2027]
    assert linear_share(5, 0, 10) == 0.5
    assert linear_share(12, 0, 10) == 1
    assert linear_share(3, 5, 5) == 0 and linear_share(5, 5, 5) == 1
    assert round_up_power(GW(1.2300000001)) == 1.23e9
    assert round_up_power(GW(1.231)) == 1.24e9
    assert round_power(GW(1.234)) == 1.23e9
    assert round2(0.125) == 0.13  # JavaScript rounds half up; Python's round() would give 0.12
    assert js_round(-0.5) == 0


def test_sector_curves():
    assert twh(SECTOR, 2025) == pytest.approx(10)
    assert twh({**SECTOR, "curve": "linear"}, 2035) == pytest.approx(12)
    assert twh(SECTOR, 2035) == pytest.approx(10 * 1.02**10)
    s = {**SECTOR, "curve": "s"}
    assert twh(s, 2050) == pytest.approx(10 * 1.02**25)
    assert twh(s, 2025) == pytest.approx(10)
    assert twh({**SECTOR, "efficiencyRate": 0.01}, 2026) == pytest.approx(10 * 1.02 * 0.99)
    # 8.76 TWh at a load factor of 0.5 is a 2 GW peak
    assert peak_from_energy(TWh(8.76), 0.5) == pytest.approx(GW(2))


def test_sub_sectors_sum_to_the_sector():
    subs = [
        {"key": "a", "label": "a", "elecShare": 0.3, "fuelShare": 0.5},
        {"key": "b", "label": "b", "elecShare": 0.7, "fuelShare": 0.5},
    ]
    with_subs = {**SECTOR, "subSectors": subs}
    for y in (2025, 2035, 2050):
        assert sector_total_energy(with_subs, y, 2025, 2050) == pytest.approx(
            sector_energy(SECTOR, y, 2025, 2050), rel=1e-12
        )
    faster = {**SECTOR, "subSectors": [{**subs[0], "growthRate": 0.1}, subs[1]]}
    assert sector_total_energy(faster, 2050, 2025, 2050) > sector_energy(SECTOR, 2050, 2025, 2050)


def test_yearly_series():
    """A sector on a yearly series: interpolated values, growth as an extra adjustment, sub-sector fuel shares."""
    series = [
        {"year": 2025, "electricity": 10.0, "fuels": 4.0, "gas": 0.0},
        {"year": 2030, "electricity": 20.0, "fuels": 2.0, "gas": 0.0},
    ]
    assert series_at(series, 2027, "electricity") == 14.0
    assert series_at(series, 2040, "fuels") == 2.0
    s = {"baseEnergy": 10.0, "growthRate": 0.0, "curve": "exp", "efficiencyRate": 0.0, "series": series}
    assert sector_energy(s, 2030, 2025, 2050) == 20.0
    assert sector_energy({**s, "growthRate": 0.01}, 2030, 2025, 2050) == pytest.approx(20 * 1.01**5)
    sub = {"elecShare": 0.5, "fuelShare": 0.5, "series": [{"year": 2025, "electricity": 1.0, "fuels": 1.0, "gas": 0.0}]}
    assert sub_fuel_share(s, sub, 2025, "fuels") == 0.25
    assert sub_fuel_share(s, sub, 2025, "gas") == 0.0


def test_measures_combine_multiplicatively():
    m = apply_measures(
        [{"year": 2050, "energy": TWh(100), "peak": GW(10)}], {"efficiency": 0.3, "saving": 0.3}, 2025, 2050
    )[0]
    assert m["netEnergy"] == pytest.approx(TWh(49))
    assert m["efficiencyEnergy"] == pytest.approx(TWh(30)) and m["savingEnergy"] == pytest.approx(TWh(21))
    assert m["netPeak"] == pytest.approx(GW(4.9))


def test_supply_helpers():
    pts = [{"year": 2025, "power": GW(1)}, {"year": 2035, "power": GW(3)}]
    assert interpolate_capacity(pts, 2020) == GW(1)
    assert interpolate_capacity(pts, 2030) == pytest.approx(GW(2))
    assert interpolate_capacity(pts, 2040) == GW(3)
    assert set_capacity_at(pts, 2030, GW(5))[1] == {"year": 2030, "power": GW(5)}
    src = {"key": "c", "enabled": True, "capacity": pts, "retireYear": 2030}
    assert source_capacity(src, 2029) == pytest.approx(GW(1.8)) and source_capacity(src, 2030) == 0
    scaled = scale_capacity_from([{"year": 2025, "power": 6e9}, {"year": 2050, "power": 20e9}], 2030, 2050, 40e9)
    assert scaled[0] == {"year": 2025, "power": 6e9} and scaled[-1] == {"year": 2050, "power": 40e9}
    assert scaled[1] == {"year": 2030, "power": 17.6e9}


def _legacy_ramp(q: dict, year: int) -> float:
    """The scenario-planning ramp formula as it was before the common rule."""

    def smooth(x: float) -> float:
        return 0.0 if x <= 0 else 1.0 if x >= 1 else x * x * (3 - 2 * x)

    return sum(
        q["rate"] * (smooth((y - q["start"] + 1) / q["rampYears"]) if q["rampYears"] > 0 else 1)
        for y in range(q["start"], year + 1)
    )


def _legacy_capacity(key: str, p: dict, year: int, base: int) -> float:
    if key == "solar":
        return p["solar"]["slope"] * max(0, year - base)
    if key in ("solarRooftop", "solarAgro"):
        return p[key]["slope"] * max(0, year - p[key]["start"] + 1)
    if key == "importElectricity":
        q = p[key]
        anchors = [{"year": q["start"] - 1, "power": 0}] + [
            {"year": q["start"] + k * q["stepYears"], "power": q["step"] * (k + 1)} for k in range(q["steps"])
        ]
        return interpolate_capacity(anchors, year)
    return _legacy_ramp(p[key], year)


@pytest.mark.parametrize("policy", ["reference", "declared", "tested"])
def test_common_rule_matches_the_old_formulas(policy):
    p = plan_presets()[policy]
    rules = rules_from_plan_params(p, 2025, 2050)
    for key in ("solar", "solarRooftop", "solarAgro", "importElectricity", "geothermal", "fusion"):
        for y in range(2025, 2051):
            assert abs(rule_capacity(rules[key], y) - _legacy_capacity(key, p, y, 2025)) < 1, (key, y)
    for y in range(2025, 2051):
        for rule_key, group in (("importClean", "cleanFuels"), ("hydrogenImport", "hydrogen")):
            q = p[group]
            old = 0 if y < q["start"] else q["share"] * linear_share(y, q["start"], 2050)
            assert rule_capacity(rules[rule_key], y) == pytest.approx(old, abs=1e-12)
    s = with_plan_params(supply_preset("medium", "declared"), p)
    shares = fuel_shares(2050, fuel_rules_of(s["sources"]))
    assert shares["importClean"] == pytest.approx(p["cleanFuels"]["share"])
    assert shares["hydrogenImport"] == pytest.approx(p["hydrogen"]["share"])
    assert math.isclose(sum(shares.values()), 1)


def test_fuel_shares_from_rules():
    sources = supply_preset("medium", "declared")["sources"]
    rules = fuel_rules_of(sources)
    assert fuel_shares(2029, rules) == {"importClean": 0, "hydrogenImport": 0, "importFossil": 1}
    assert fuel_shares(2039, rules)["hydrogenImport"] == 0
    # a detached (points mode) fuel rule still stands for its band
    detached = {k: {**r, "mode": "points"} for k, r in rules.items()}
    assert fuel_shares(2050, detached) == fuel_shares(2050, rules)
    # clean + hydrogen above 1 scale down together; a source without a rule has no share
    big = {k: {**r, "total": 0.8, "rate": 1, "start": 2025} for k, r in rules.items()}
    s = fuel_shares(2050, big)
    assert s["importClean"] + s["hydrogenImport"] == pytest.approx(1) and s["importFossil"] == 0
    assert fuel_shares(2050, {}) == {"importClean": 0, "hydrogenImport": 0, "importFossil": 1}
    assert fuel_rules_of([s for s in sources if s["key"] != "importClean"]).get("importClean") is None


def test_a_fuel_source_without_a_rule_is_all_fossil_in_the_plan():
    scenario = supply_preset("medium", "declared")
    bare = {**scenario, "sources": [{k: v for k, v in s.items() if k != "rule"} for s in scenario["sources"]]}
    plan = plan_supply(
        bare, [2050], [{"year": 2050, "energy": 0.0, "peak": 0.0}], [{"year": 2050, "fuels": 5.0, "gas": 1.0}]
    )
    by = {p["source"]: p["energy"] for p in plan["fuels"]}
    assert by["importFossil"] == 5.0 and by["importClean"] == 0 and by["hydrogenImport"] == 0


def test_fill_missing_rules_gives_a_scenario_the_presets_rules_explicitly():
    declared = supply_preset("medium", "declared")
    partial = {
        **declared,
        "sources": [
            {k: v for k, v in s.items() if k != "rule"} if s["key"] in ("importClean", "fusion") else s
            for s in declared["sources"]
        ],
    }
    filled = fill_missing_rules(partial)
    rule = lambda sc, k: next(s for s in sc["sources"] if s["key"] == k).get("rule")  # noqa: E731
    assert rule(filled, "importClean") == rule(declared, "importClean")
    assert rule(filled, "fusion") == rule(declared, "fusion")
    # a scenario that has all its rules comes back as it is
    assert fill_missing_rules(declared) is declared


def test_rule_semantics():
    imp = rules_from_plan_params(plan_presets()["declared"], 2025, 2050)["importElectricity"]
    assert [rule_capacity(imp, y) / 1e9 for y in (2029, 2030, 2035, 2040, 2045, 2050)] == [0, 1, 2, 3, 4, 4]
    assert rule_capacity({"mode": "points", "start": 2030, "initial": 1, "rate": 1, "rampYears": 0}, 2040) == 0
    rule = {"mode": "rule", "start": 2030, "initial": 1, "rate": 1, "rampYears": 0, "total": 3}
    assert rule_capacity(rule, 2040) == 3


def _gas_only(rate: float | None) -> dict:
    gas = next(x for x in supply_preset("medium", "declared")["sources"] if x["key"] == "gas")
    gas = {**gas, "capacity": [{"year": 2025, "power": GW(10)}]}
    if rate is None:
        gas.pop("maxBuildRate", None)
    else:
        gas["maxBuildRate"] = rate
    return {"sources": [gas], "fillPriority": []}


def _need(gw: list[float]) -> list[dict]:
    return [{"year": 2025 + i, "energy": GW(g) * 0.55 * SECONDS_PER_YEAR, "peak": 0.0} for i, g in enumerate(gw)]


def _curve(s: dict) -> list[float]:
    return [round(c["power"] / 1e9, 6) for c in s["sources"][0]["capacity"]]


def test_gas_filler_with_a_build_rate():
    s, short = fill_gas(_gas_only(None), _need([10, 10, 14, 20]), 2026)
    assert _curve(s) == [10, 10, 14, 20] and short == []
    s, short = fill_gas(_gas_only(GW(1.5)), _need([10, 10, 10, 10, 13]), 2026)  # early build for a later need
    assert _curve(s) == [10, 10, 10, 11.5, 13] and short == []
    s, short = fill_gas(_gas_only(GW(1.5)), _need([10, 10, 11, 4, 4]), 2026)  # falls are free
    assert _curve(s) == [10, 10, 11, 4, 4] and short == []
    s, _ = fill_gas(_gas_only(GW(1)), _need([10, 15, 15, 15]), 2026)  # the history years follow the need
    assert _curve(s)[1] == 15
    s, short = fill_gas(_gas_only(GW(1)), _need([10, 10, 14, 14]), 2026)
    assert _curve(s) == [10, 10, 11, 12]
    assert [(x["year"], round(x["power"] / 1e9, 6)) for x in short] == [(2027, 3), (2028, 2)]
    assert (
        refill_gas(_gas_only(GW(1)), _need([10, 10, 14, 14]), 2026)
        == fill_gas(_gas_only(GW(1)), _need([10, 10, 14, 14]), 2026)[0]
    )


def _gas_with(rate=None, **over) -> dict:
    s = _gas_only(rate)
    s["sources"][0] = {**s["sources"][0], "capacityFactor": 0.55, "capacityCredit": 0.9, **over}
    return s


def _demand_of(rows: list[dict]) -> list[dict]:
    return [
        {"year": 2025 + i, "energy": GW(r.get("gw", 0)) * 0.55 * SECONDS_PER_YEAR, "peak": GW(r.get("peak", 0))}
        for i, r in enumerate(rows)
    ]


def _short(short: list[dict]) -> list[tuple[int, float]]:
    return [(x["year"], round(x["power"] / 1e9, 6)) for x in short]


def test_gas_filler_with_zero_credit_or_capacity_factor():
    # credit 0 with a peak gap: the energy is covered, the peak is a shortfall (not millions of GW)
    s, short = fill_gas(_gas_with(capacityCredit=0), _demand_of([{"gw": 3, "peak": 5}]), 2026)
    assert _curve(s) == [3] and _short(short) == [(2025, 5)]
    # capacity factor 0 with an energy gap: the peak is covered (2 GW at credit 0.9), the energy is a shortfall
    s, short = fill_gas(_gas_with(capacityFactor=0), _demand_of([{"gw": 4, "peak": 2}]), 2026)
    assert _curve(s) == [2.23] and _short(short) == [(2025, 2.2)]
    # both zero: the gas stays at 0 and every year with a need is a shortfall
    s, short = fill_gas(
        _gas_with(capacityFactor=0, capacityCredit=0), _demand_of([{"gw": 2, "peak": 1}, {}, {"gw": 3}]), 2026
    )
    assert _curve(s) == [0, 0, 0] and [y for y, _ in _short(short)] == [2025, 2027]
    # credit 0 but no peak gap: no shortfall
    s, short = fill_gas(_gas_with(capacityCredit=0), _demand_of([{"gw": 6}, {"gw": 7}]), 2026)
    assert _curve(s) == [6, 7] and short == []
    # with a build rate a year short for both reasons is listed once, with the larger gap
    _, short = fill_gas(
        _gas_with(GW(1), capacityCredit=0),
        _demand_of([{"gw": 10}, {"gw": 10}, {"gw": 14, "peak": 0.5}, {"gw": 14}]),
        2026,
    )
    years = [y for y, _ in _short(short)]
    assert years == sorted(set(years)) and 2027 in years
    assert dict(_short(short))[2027] == 3
    # normal values: as before
    s, short = fill_gas(_gas_with(), _demand_of([{"gw": 10}, {"gw": 14}, {"gw": 20}]), 2026)
    assert _curve(s) == [10, 14, 20] and short == []


@pytest.mark.parametrize(
    ("x", "js"),
    [
        (12.0, "12"),
        (0.5, "0.5"),
        (1e-7, "1e-7"),
        (0.00001, "0.00001"),
        (123456789012.5, "123456789012.5"),
        (1e21, "1e+21"),
        (-2.25, "-2.25"),
        (0.1 + 0.2, "0.30000000000000004"),
        (6, "6"),
        (0.0, "0"),
    ],
)
def test_js_number(x, js):
    assert js_number(x) == js


def test_stringify_matches_javascript():
    assert stringify({"a": [1.0, 2.5], "b": "שלום", "c": True, "d": None}) == '{"a":[1,2.5],"b":"שלום","c":true}'
