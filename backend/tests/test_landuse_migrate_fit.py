"""Direct tests of landuse.py, migrate.py and fit_presets.py (before: goldens, the API and `--check` only)."""

from __future__ import annotations

import pytest

from energy_model.data import DEMAND_PRESETS, SUPPLY_PRESETS, data_dir
from energy_model.fit_presets import NAMES, fit, fmt_line, main, render
from energy_model.landuse import compute_land_use, land_footprint
from energy_model.migrate import (
    migrate_demand_v1,
    migrate_file,
    migrate_projects_v1,
    migrate_supply_v1,
)
from energy_model.units import from_gw as GW


def pv(**patch) -> dict:
    return {
        "key": "solar",
        "label": "pv",
        "enabled": True,
        "renewable": True,
        "capacity": [{"year": 2025, "power": GW(1)}, {"year": 2030, "power": GW(3)}, {"year": 2035, "power": GW(1)}],
        "capacityFactor": 0.25,
        "capacityCredit": 0.1,
        "landUse": 0.0125,
        "landUseImprovement": 0.01,
        **patch,
    }


def test_the_footprint_falls_by_the_improvement_every_year_after_the_base_year():
    s = pv()
    assert land_footprint(s, 2025, 2025) == pytest.approx(0.0125)
    assert land_footprint(s, 2035, 2025) == pytest.approx(0.0125 * 0.99**10)
    assert land_footprint(s, 2020, 2025) == pytest.approx(0.0125)
    assert land_footprint({"key": "x"}, 2030, 2025) == 0


def test_land_use_adds_new_power_at_its_years_footprint_and_removes_land_pro_rata():
    rows = {r["year"]: r["area"] for r in compute_land_use({"sources": [pv()]}, list(range(2025, 2036)))}
    assert rows[2025] == pytest.approx(GW(1) * 0.0125)
    # 2 GW added between 2025 and 2030, each year's addition at that year's footprint
    grown = GW(1) * 0.0125 + sum(GW(0.4) * land_footprint(pv(), y, 2025) for y in range(2026, 2031))
    assert rows[2030] == pytest.approx(grown)
    assert rows[2035] == pytest.approx(grown * (GW(1) / GW(3)))


def test_land_use_of_no_years_is_empty_and_a_disabled_source_has_no_land():
    assert compute_land_use({"sources": [pv()]}, []) == []
    assert all(r["area"] == 0 for r in compute_land_use({"sources": [pv(enabled=False)]}, [2025, 2030]))


def test_migrate_demand_v1_converts_twh_percent_and_names():
    v1 = {
        "id": "d",
        "name": "d",
        "baseYear": 2025,
        "horizonYear": 2050,
        "measures": {"efficiencyPct": 7, "savingPct": 5},
        "sectors": [
            {
                "key": "x",
                "label": "x",
                "baseTWh": 10,
                "growthPct": 2,
                "curve": "exp",
                "efficiencyPct": 0.5,
                "loadFactor": 0.5,
                "nonElectric": {"fuelsTWh": 4, "gasTWh": 1, "growthPct": 1},
            }
        ],
    }
    out = migrate_demand_v1(v1)
    sector = out["sectors"][0]
    assert sector["baseEnergy"] == pytest.approx(10 * 3.6e15)
    assert sector["growthRate"] == pytest.approx(0.02)
    assert sector["efficiencyRate"] == pytest.approx(0.005)
    assert sector["nonElectric"]["fuels"] == pytest.approx(4 * 3.6e15)
    assert out["measures"] == {"efficiency": pytest.approx(0.07), "saving": pytest.approx(0.05)}
    assert "preset" not in out


def test_migrate_supply_v1_converts_gw_and_takes_the_economics_from_the_preset():
    v1 = {
        "id": "s",
        "name": "s",
        "preset": "declared",
        "demandPreset": "medium",
        "fillPriority": ["gas"],
        "sources": [
            {
                "key": "gas",
                "label": "gas",
                "enabled": True,
                "renewable": False,
                "capacityGW": [{"year": 2025, "gw": 12}],
                "capacityFactor": 0.6,
                "capacityCredit": 0.9,
                "maxGW": 20,
            }
        ],
    }
    gas = migrate_supply_v1(v1)["sources"][0]
    assert gas["capacity"] == [{"year": 2025, "power": GW(12)}]
    assert gas["maxPower"] == GW(20)
    assert "capitalCost" in gas  # from the declared medium preset


def test_migrate_supply_v1_refuses_an_unknown_preset_name():
    with pytest.raises(ValueError):
        migrate_supply_v1({"preset": "../x", "demandPreset": "medium", "sources": []})


def test_migrate_projects_v1_converts_mw_and_percent():
    out = migrate_projects_v1({"projects": [{"id": "a", "mw": 5, "progressPct": 40}, {"id": "b", "progressPct": 0}]})
    assert out["projects"][0] == {"id": "a", "power": 5e6, "progress": pytest.approx(0.4)}
    assert "power" not in out["projects"][1]


def test_migrate_file_converts_v1_and_leaves_v2_and_unknown_kinds_alone():
    v2 = {"schema": "energy-dashboard/v2", "kind": "demand", "data": {"x": 1}}
    assert migrate_file(v2) is v2
    unknown = {"schema": "energy-dashboard/v1", "kind": "other", "data": {}}
    assert migrate_file(unknown) is unknown
    out = migrate_file({"schema": "energy-dashboard/v1", "kind": "projects", "data": {"projects": []}})
    assert out["schema"] == "energy-dashboard/v2"


def test_fit_renders_the_committed_file_for_every_preset():
    for level in DEMAND_PRESETS:
        for policy in SUPPLY_PRESETS:
            path = data_dir() / "scenarios" / f"supply-{level}-{policy}.json"
            assert render(fit(level, policy)) == path.read_text(encoding="utf-8")


def test_fit_names_come_from_the_shared_names_file():
    s = fit("low", "tested")
    assert s["name"] == f"{NAMES['supply']['tested']} · {NAMES['demand']['low']} {NAMES['sampleSuffix']}"
    assert (s["id"], s["preset"], s["demandPreset"]) == ("preset-supply-low-tested", "tested", "low")
    assert f'"savedAt": "{NAMES["savedAt"]}"' in render(s)


def test_fmt_line_spaces_after_commas_and_colons():
    assert fmt_line({"a": [1, 2], "b": {"c": 3}}) == '{"a": [1, 2], "b": {"c": 3}}'.replace("[1, 2]", "[1,2]")


def test_main_check_succeeds_on_the_committed_presets(capsys):
    assert main(["--check"]) == 0
    assert "DIFFERENT" not in capsys.readouterr().out
