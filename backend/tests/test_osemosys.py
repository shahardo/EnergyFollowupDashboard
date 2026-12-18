"""מודל OSeMOSYS שנבנה מהנתונים של הדשבורד: כל מקור ומגזר נמצא בו, הביקוש שווה לזה של הדשבורד, הגבולות של
מצבי ההרצה, פתרון של כל התרחישים, והייצוא בפריסה של osemosys_israel נפתר לאותה תוצאה."""

from __future__ import annotations

import logging
import math

import pytest

from energy_model.data import catalog, demand_preset, supply_preset
from energy_model.fuel import FINAL_EMISSION_FACTOR
from energy_model.osemosys.build import (
    J_PER_PJ,
    PJ_PER_GW_YEAR,
    build_model_dict,
    energy_system,
    final_energy,
    history_until,
    max_annual_build,
    model_years,
    sector_commodities,
)
from energy_model.supply import compute_demand_series, source_capacity
from energy_model.units import SECONDS_PER_YEAR

logging.getLogger("linopy").setLevel(logging.WARNING)

LEVELS = ("low", "medium", "high")
POLICIES = ("reference", "declared", "tested")


def techs(m: dict) -> dict[str, dict]:
    return {t["id"]: t for t in m["technologies"]}


def test_every_source_and_sector_is_in_the_model():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    m = build_model_dict(d, s)
    ids = techs(m)
    for src in catalog()["sources"]:
        assert src["technology"] in ids, src["key"]
    demands = {c["id"] for c in m["commodities"] if "demand_annual" in c}
    assert demands == {v["commodity"] for v in sector_commodities().values()}
    # every commodity a technology uses is made by another one (no dangling inputs)
    made = {c for t in m["technologies"] for mo in t["operating_modes"] for c in mo.get("output_activity_ratio", {})}
    used = {c for t in m["technologies"] for mo in t["operating_modes"] for c in mo.get("input_activity_ratio", {})}
    assert used <= made, sorted(used - made)
    assert model_years(d) == m["time_definition"]["years"] == list(range(2025, 2051))
    assert math.isclose(sum(m["time_definition"]["year_split"].values()), 1)


def test_units_at_the_solver_boundary():
    assert PJ_PER_GW_YEAR == pytest.approx(31.536)
    s = supply_preset("medium", "declared")
    gas = next(x for x in s["sources"] if x["key"] == "gas")
    t = techs(build_model_dict(demand_preset("medium"), s))["PWR_gas"]
    assert t["capex"] == pytest.approx(gas["capitalCost"] * 1e3)  # $/W → $M/GW
    mode = t["operating_modes"][0]
    assert mode["input_activity_ratio"]["NaturalGas"] == pytest.approx(1 / gas["efficiency"])
    assert mode["emission_activity_ratio"]["CO2"] == pytest.approx(gas["emissionFactor"] * 1e6)  # kg/J → Mt/PJ
    assert mode["opex_variable"] == pytest.approx(gas["variableCost"] * 1e9)  # $/J → $M/PJ
    assert t["residual_capacity"]["2025"] == pytest.approx(gas["capacity"][0]["power"] / 1e9)


def test_demand_is_the_dashboards_net_final_energy():
    d = demand_preset("medium")
    ds = compute_demand_series(d)
    fe = final_energy(d)
    for i, y in enumerate(ds["years"]):
        elec = sum(c["electricity"].get(y, 0) for c in fe.values())
        assert elec == pytest.approx(ds["totals"][i]["energy"], rel=1e-9)
    # the demand commodity is the useful energy: each carrier × its end-use efficiency
    es = energy_system()
    m = build_model_dict(d, supply_preset("medium", "declared"))
    tp = next(c for c in m["commodities"] if c["id"] == "TransportPrivate")
    eff = es["endUse"]["transport"]
    c = fe["TransportPrivate"]
    expected = sum(c[k][2040] * eff[k]["efficiency"] for k in ("electricity", "fuels", "gas")) / J_PER_PJ
    assert tp["demand_annual"]["ISRAEL"]["2040"] == pytest.approx(expected)
    assert math.isclose(sum(tp["demand_profile"].values()), 1)


def test_fuel_emission_factors_match_the_dashboard():
    es = energy_system()
    blends = es["fuelBlends"]
    for commodity, key in (
        ("OilProducts", "importFossil"),
        ("CleanFuel", "importClean"),
        ("Hydrogen", "hydrogenImport"),
    ):
        assert blends[commodity]["emissionFactor"] == pytest.approx(FINAL_EMISSION_FACTOR[key])
    assert es["gasEmissionFactor"] == pytest.approx(FINAL_EMISSION_FACTOR["gasDirect"])


def test_run_mode_limits():
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    by_key = {x["key"]: x for x in s["sources"]}
    capped = techs(build_model_dict(d, s, "capped"))
    # coal: its fleet until its retire year
    coal = by_key["coal"]
    res = capped["PWR_coal"]["residual_capacity"]
    assert res["2025"] == pytest.approx(coal["capacity"][0]["power"] / 1e9) and res[str(coal["retireYear"])] == 0
    # a disabled source cannot be built; an enabled one keeps its cap
    assert all(v == 0 for v in capped["PWR_nuclear"]["capacity_gross_max"].values())
    assert capped["PWR_solar"]["capacity_gross_max"]["2050"] == pytest.approx(by_key["solar"]["maxPower"] / 1e9)
    # no new build in the base year, nor before a source's earliest year
    fusion = capped["PWR_fusion"]["capacity_additional_max"]
    assert fusion["2039"] == 0 and fusion["2040"] > 0
    assert capped["PWR_solar"]["capacity_additional_max"]["2025"] == 0
    assert capped["PWR_solar"]["capacity_additional_max"]["2026"] > 0
    # LNG cannot be imported before its earliest year
    lng = capped["IMP_LNG"]["activity_annual_max"]
    assert lng["2029"] == 0 and lng["2030"] > 0
    # follow: the dashboard's curve is the minimum
    follow = techs(build_model_dict(d, s, "follow"))
    solar_2050 = next(p["power"] for p in by_key["solar"]["capacity"] if p["year"] == 2050)
    assert follow["PWR_solar"]["capacity_gross_min"]["2050"] == pytest.approx(solar_2050 / 1e9)
    # the solar profile keeps the source's yearly capacity factor
    split = energy_system()["timeslices"]
    cf = follow["PWR_solar"]["capacity_factor"]
    assert sum(cf[ts] * split[ts] for ts in cf) == pytest.approx(by_key["solar"]["capacityFactor"])


def test_a_sector_can_override_its_end_use_technology():
    """A sector's own `endUse` values replace its kind's defaults in the technologies and in the useful demand."""
    d, sup = demand_preset("medium"), supply_preset("medium", "declared")
    plain = build_model_dict(d, sup)
    use = "USE_HeatCoolResidential_FUEL"
    default_eff = energy_system()["endUse"]["heatCool"]["fuels"]["efficiency"]
    assert techs(plain)[use]["operating_modes"][0]["input_activity_ratio"] == {"Fuels": pytest.approx(1 / default_eff)}

    override = {"fuels": {"efficiency": 0.5, "capitalCost": 2.0, "operatingLife": 10}}
    changed = {
        **d,
        "sectors": [{**s, "endUse": override} if s["key"] == "heatCoolResidential" else s for s in d["sectors"]],
    }
    m = build_model_dict(changed, sup)
    assert techs(m)[use]["operating_modes"][0]["input_activity_ratio"] == {"Fuels": pytest.approx(1 / 0.5)}
    assert techs(m)[use]["operating_life"] == 10
    # every other end-use technology keeps the kind's defaults
    for tid, t in techs(plain).items():
        if tid != use and tid.startswith("USE_"):
            assert techs(m)[tid]["operating_modes"] == t["operating_modes"], tid

    # the sector's useful demand follows the efficiencies (electricity + fuels x efficiency)
    def annual(model: dict) -> float:
        c = next(x for x in model["commodities"] if x["id"] == "HeatCoolResidential")
        return sum(c["demand_annual"]["ISRAEL"].values())

    assert annual(m) > annual(plain)  # 0.5 > the default fuel efficiency


def test_no_double_counting_and_resource_limits():
    """Green hydrogen emits nothing of its own (its electricity is counted at generation); free waste is capped."""
    m = techs(build_model_dict(demand_preset("medium"), supply_preset("medium", "tested")))
    green = m["H2_hydrogenGreen"]["operating_modes"][0]
    assert green["input_activity_ratio"] == {"Electricity": pytest.approx(1 / 0.65)}
    assert "emission_activity_ratio" not in green
    waste = next(f for f in energy_system()["fuelImports"] if f["commodity"] == "Waste")
    cap = waste["activityAnnualMax"] / J_PER_PJ
    assert all(v == pytest.approx(cap) for v in m["IMP_Waste"]["activity_annual_max"].values())
    # earliestYear still applies with no annual cap
    assert m["IMP_LNG"]["activity_annual_max"]["2029"] == 0


@pytest.mark.parametrize("policy", POLICIES)
def test_supply_economics_are_plausible(policy):
    """Sample economics stay within public ranges (NREL ATB / IRENA / Lazard / IPCC AR5), in SI."""
    for s in supply_preset("medium", policy)["sources"]:
        k = s["key"]
        assert 0.1 <= s["capitalCost"] <= 20, k  # $/W = $100–20,000/kW
        assert 0 <= s["fixedCost"] <= 0.05 * s["capitalCost"] + 0.05, k  # $/W/yr: a few % of capex
        assert 0 <= s["variableCost"] <= 3e-8, k  # $/J ≤ ~$110/MWh
        assert 5 <= s["operatingLife"] <= 80, k
        assert 0 <= s["capacityFactor"] <= 1 and 0 <= s["capacityCredit"] <= 1, k
        assert 0 < (s.get("efficiency") or 1) <= 1, k
        assert 0 <= s["emissionFactor"] <= 3e-7, k  # kg/J ≤ ~1.1 kg/kWh (coal lifecycle ≈ 0.82)
    storage = next(s for s in supply_preset("medium", policy)["sources"] if s["key"] == "storage")
    assert storage["capitalCost"] >= 0.8  # a ~4 h battery: ~$250–350/kWh ≈ $1000–1400/kW


def test_system_parameters_are_plausible():
    es = energy_system()
    assert 0.02 <= es["discountRate"] <= 0.1
    # the reserve margin applies to the highest timeslice average, so it includes the peak-to-timeslice ratio
    assert 1.3 <= es["reserveMargin"] <= 1.8
    for profile in [*es["capacityProfiles"].values(), *es["demandProfiles"].values()]:
        if not isinstance(profile, dict):
            continue  # a $comment
        assert all(v >= 0 for k, v in profile.items() if not k.startswith("$"))
    for f in es["fuelImports"]:
        assert 0 <= f["price"] <= 5e-8, f["commodity"]  # $/J ≤ $50/GJ


def test_end_use_fleet_starts_at_the_base_year_mix():
    d = demand_preset("medium")
    m = build_model_dict(d, supply_preset("medium", "declared"))
    t = techs(m)["USE_TransportPrivate_FUEL"]
    spec = energy_system()["endUse"]["transport"]["fuels"]
    fuels = final_energy(d)["TransportPrivate"]["fuels"][2025]
    assert t["residual_capacity"]["2025"] == pytest.approx(
        fuels * spec["efficiency"] / (spec["capacityFactor"] * SECONDS_PER_YEAR) / 1e9
    )
    assert t["residual_capacity"]["2040"] == 0  # 15-year life: retired linearly by 2040
    fixed = techs(m)["USE_ElecResidential_ELEC"]
    elec = final_energy(d)["ElecResidential"]["electricity"][2030]
    assert fixed["activity_annual_min"]["2030"] == pytest.approx(elec / J_PER_PJ)


def test_new_build_per_year_is_capped():
    """No source builds more than its maxAnnualBuild in a year after the history years (solar: 1.2 GW/yr)."""
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    assert max_annual_build({"key": "solar"}) == pytest.approx(1.2)
    m = techs(build_model_dict(d, s, "free"))
    hist = history_until()
    for src in s["sources"]:
        if not src["enabled"]:
            continue
        tech = next(c["technology"] for c in catalog()["sources"] if c["key"] == src["key"])
        adds = m[tech]["capacity_additional_max"]
        assert adds[str(d["baseYear"])] == 0
        for y, v in adds.items():
            if int(y) > hist and v > 0:
                assert v == pytest.approx(max_annual_build(src)), (src["key"], y)
    # the end-use fleets of switching kinds are capped too, so the carrier mix can't flip within a year
    use = [t for tid, t in m.items() if tid.startswith("USE_") and "residual_capacity" in t]
    assert use and all(max(t["capacity_additional_max"].values()) < 1e5 for t in use)


def test_a_sources_own_max_build_rate_is_the_model_limit():
    """The model reads the source's `maxBuildRate`, so the dashboard and OSeMOSYS share one limit."""
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    s = {**s, "sources": [{**x, "maxBuildRate": 0.3e9} if x["key"] == "solar" else x for x in s["sources"]]}
    m = techs(build_model_dict(d, s, "free"))
    adds = m["PWR_solar"]["capacity_additional_max"]
    assert adds[str(history_until() + 1)] == pytest.approx(0.3)


def test_end_use_fleets_run_at_their_average_yearly_use():
    """Switching end-use fleets may run at full capacity in a timeslice, but over a year at most capacityFactor, so an
    existing fleet (gas boilers) can't take over another carrier's share without new build."""
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    use = [t for tid, t in techs(build_model_dict(d, s, "free")).items() if tid.startswith("USE_")]
    switching = [t for t in use if "residual_capacity" in t]
    assert switching
    for t in switching:
        commodity, tag = t["id"][4:].rsplit("_", 1)
        kind = next(v["kind"] for v in sector_commodities().values() if v["commodity"] == commodity)
        carrier = {"ELEC": "electricity", "FUEL": "fuels", "GAS": "gas"}[tag]
        cf = energy_system()["endUse"][kind][carrier].get("capacityFactor", 1.0)
        assert t.get("availability_factor", 1.0) == pytest.approx(cf), t["id"]
    # fixed kinds hold every carrier at the dashboard's value and need no limit
    assert all("availability_factor" not in t for t in use if "residual_capacity" not in t)


def test_history_years_hold_the_dashboard():
    """Up to historyUntil every enabled source's capacity is the dashboard's and the carrier split is held."""
    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    hist = history_until()
    assert hist > d["baseYear"]
    m = build_model_dict(d, s, "free")
    ids = techs(m)
    for src in s["sources"]:
        if not src["enabled"]:
            continue
        t = ids[next(c["technology"] for c in catalog()["sources"] if c["key"] == src["key"])]
        want = source_capacity(src, hist) / 1e9
        assert t["capacity_gross_min"][str(hist)] == pytest.approx(want), src["key"]
        assert t["capacity_gross_max"][str(hist)] >= want - 1e-9
    switching = [t for tid, t in ids.items() if tid.startswith("USE_") and "residual_capacity" in t]
    assert all(str(hist) in t["activity_annual_min"] for t in switching)
    assert all(t["activity_annual_min"][str(hist + 1)] == 0 for t in switching)
    # no planning reserve while the fleet is given, then phased in up to the full value
    rm = m["reserve_margin"]
    assert rm[str(hist)] == 0 and 1 < rm[str(hist + 1)] < energy_system()["reserveMargin"]
    assert rm[str(d["horizonYear"])] == pytest.approx(energy_system()["reserveMargin"])


@pytest.mark.parametrize("level", LEVELS)
@pytest.mark.parametrize("policy", POLICIES)
def test_every_preset_solves_in_every_mode(level, policy):
    from energy_model.osemosys.solve import run

    d, s = demand_preset(level), supply_preset(level, policy)
    for mode in ("free", "capped", "follow"):
        r = run(d, s, mode)
        assert r["status"] == "optimal", (mode, r)
        if mode == "follow":
            # follow keeps at least the dashboard's capacity of every enabled source
            cap = {(c["source"], c["year"]): c["power"] for c in r["capacity"]}
            for src in s["sources"]:
                if src["enabled"]:
                    for y in (history_until(), 2030, 2040, 2050):
                        want = source_capacity(src, y)
                        assert cap[(src["key"], y)] >= want * (1 - 1e-6) - 1e3, (src["key"], y)
        # electricity made covers electricity used by the end-use technologies, every year
        for y in r["years"]:
            made = sum(p["electricity"] for p in r["production"] if p["year"] == y)
            used = sum(e["energy"] for e in r["endUse"] if e["year"] == y and e["carrier"] == "electricity")
            assert made >= used * (1 - 1e-6), (mode, y)
        assert all(e["co2"] >= -1e3 for e in r["emissions"])
        # the emissions per source add up to the total, every year
        for e in r["emissions"]:
            parts = sum(x["co2"] for x in r["emissionsBySource"] if x["year"] == e["year"])
            assert parts == pytest.approx(e["co2"], rel=1e-9, abs=1e3), (mode, e["year"])
        # fuels burnt in final use are split by fuel (`_finalUse:<fuel>`); only emission-free technologies stay plain
        assert all(abs(x["co2"]) < 1e3 for x in r["emissionsBySource"] if x["source"] == "_finalUse"), mode
        assert r["objective"] > 0


# Free until 2034, then $0.3/kg: import capacity built from 2030 sits idle and would switch on within a year or two
SUDDEN_CARBON = {"carbonPrice": {"points": [{"year": 2034, "price": 0.0}, {"year": 2035, "price": 0.3}]}}


def test_export_loads_and_solves_to_the_same_objective(tmp_path):
    from tz.osemosys import Model

    from energy_model.osemosys.export import export

    path = export("medium", "declared", tmp_path, "free")
    assert path.name == "israel_energy_model.yaml" and (path.parent / "README.md").exists()
    # The export has no output ramp (a custom constraint, see the README), so compare with the model without it:
    # the test then checks the export itself and does not depend on the ramp being slack on this preset.
    direct = Model(**build_model_dict(demand_preset("medium"), supply_preset("medium", "declared"), "free"))
    loaded = Model.from_yaml(str(path))
    assert direct.solve(solver_name="highs")[0] == "ok"
    assert loaded.solve(solver_name="highs")[0] == "ok"
    assert float(loaded.objective) == pytest.approx(float(direct.objective), rel=1e-6)
    assert "RAMP_" not in path.read_text(encoding="utf-8")
    assert "Not exported" in (path.parent / "README.md").read_text(encoding="utf-8")


def test_the_output_ramp_makes_a_difference_that_the_export_does_not_carry(tmp_path):
    """When a carbon price makes idle import capacity attractive all at once, the ramp binds: the built model costs more
    than the exported one, which has no ramp."""
    from tz.osemosys import Model

    from energy_model.osemosys.build import build_model, build_model_dict
    from energy_model.osemosys.export import export

    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    with_ramp = build_model(d, s, "free", SUDDEN_CARBON)
    without = Model(**build_model_dict(d, s, "free", SUDDEN_CARBON))
    exported = Model.from_yaml(str(export("medium", "declared", tmp_path, "free", SUDDEN_CARBON)))
    for m in (with_ramp, without, exported):
        assert m.solve(solver_name="highs")[0] == "ok"
    assert float(exported.objective) == pytest.approx(float(without.objective), rel=1e-6)
    assert float(with_ramp.objective) > float(without.objective) * (1 + 1e-6)


def test_parameters_cover_the_whole_model():
    from energy_model.osemosys.build import build_model_dict
    from energy_model.osemosys.params import parameters

    demand, supply = demand_preset("medium"), supply_preset("medium", "declared")
    m = build_model_dict(demand, supply, "capped")
    p = parameters(demand, supply, "capped")
    assert [t["id"] for t in p["technologies"]] == [t["id"] for t in m["technologies"]]
    assert {d["commodity"] for d in p["demand"]} == {c["id"] for c in m["commodities"] if "demand_annual" in c}
    assert all(len(d["values"]) == len(p["system"]["years"]) for d in p["demand"])
    assert all(d["label"] != d["commodity"] for d in p["demand"])  # every demand commodity has its sector's name
    imports = {t["id"][4:] for t in m["technologies"] if t["id"].startswith("IMP_")}
    assert {f["commodity"] for f in p["fuels"]} == imports
    # capped: a source with maxPower gets it as its capacity limit (GW)
    solar = next(s for s in supply["sources"] if s["key"] == "solar")
    row = next(t for t in p["technologies"] if t["id"] == "PWR_solar")
    assert row["capacityMax"]["max"] == pytest.approx(solar["maxPower"] / 1e9)


def test_final_use_emissions_key_by_fuel():
    from energy_model.osemosys.solve import final_use_key

    assert final_use_key("BLD_OilProducts") == "_finalUse:OilProducts"
    assert final_use_key("BLD_Hydrogen") == "_finalUse:Hydrogen"
    assert final_use_key("USE_residential_GAS") == "_finalUse:gas"
    assert final_use_key("IMP_Coal") == "_finalUse"


# ---------- electricity import: ceiling, build rate and output ramp ----------
IMPORT = "importElectricity"
HIGH_CARBON = {"carbonPrice": {"points": [{"year": 2025, "price": 0.12}]}}  # makes import attractive against gas


def _import_rows(r):
    cap = {c["year"]: c["power"] / 1e9 for c in r["capacity"] if c["source"] == IMPORT}
    out = {p["year"]: p["electricity"] / 1e15 for p in r["production"] if p["source"] == IMPORT}
    return cap, out


@pytest.mark.parametrize("mode", ["free", "capped", "follow"])
def test_electricity_import_obeys_potential_build_rate_and_output_ramp(mode):
    from energy_model.osemosys.build import output_ramp
    from energy_model.osemosys.solve import run

    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    src = next(x for x in s["sources"] if x["key"] == IMPORT)
    cat = next(x for x in catalog()["sources"] if x["key"] == IMPORT)
    potential = (src.get("maxPower") or cat["potentialGW"] * 1e9) / 1e9
    rate = output_ramp(src, cat)
    r = run(d, s, mode, system=HIGH_CARBON)
    assert r["status"] == "optimal"
    cap, out = _import_rows(r)
    years = sorted(cap)
    for a, b in zip(years, years[1:], strict=False):
        if b > history_until():
            assert cap[b] - cap[a] <= src["maxBuildRate"] / 1e9 + 1e-6, (mode, b)
            assert out.get(b, 0) - out.get(a, 0) <= rate + 1e-6, (mode, b)
    assert max(cap.values()) <= potential + 1e-6, mode
    assert max(out.values()) > 0, mode  # at this carbon price the import is really used


def test_electricity_import_is_listed_in_the_import_group_at_90_dollars_per_mwh():
    from energy_model.osemosys.params import parameters

    d, s = demand_preset("medium"), supply_preset("medium", "declared")
    row = next(t for t in parameters(d, s, "free")["technologies"] if t["id"] == f"PWR_{IMPORT}")
    assert row["group"] == "import" and row["source"] == IMPORT
    src = next(x for x in s["sources"] if x["key"] == IMPORT)
    assert src["variableCost"] * 3.6e9 == pytest.approx(90)


def test_output_ramp_needs_the_tz_osemosys_internals():
    from energy_model.osemosys.build import build_model

    m = build_model(demand_preset("medium"), supply_preset("medium", "declared"), "free")
    assert hasattr(m, "_m") and "TotalTechnologyAnnualActivity" in m._linear_expressions
    assert any(name.startswith(f"RAMP_PWR_{IMPORT}_") for name in m._m.constraints)
