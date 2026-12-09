"""WP-18: the API and store minors (ids, mirror names, atomic writes, ETags, settings, schema strictness)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from api.deps import Settings, _env
from api.store import PreconditionFailed, Store, changed_files, mirrored_name, valid_id
from energy_model.data import demand_preset, supply_preset
from energy_model.migrate import migrate_supply_v1

from .test_api import envelope, make_client, pair


@pytest.fixture
def client(tmp_path):
    with make_client(tmp_path / "c") as c:
        yield c


# ── ids and bucket names ──
def test_valid_id_rejects_a_trailing_newline():
    assert valid_id("abc_123-X")
    assert not valid_id("abc\n")  # `$` would have let this through
    assert not valid_id("") and not valid_id("a" * 65) and not valid_id("../x")


@pytest.mark.parametrize(
    "name,ok",
    [
        ("runs/abc123.json", True),
        ("runs/abc123.result.json", True),
        ("runs/abc123.params.json", True),
        ("runs/abc123.log", True),
        ("scenarios/abc123.json", True),
        ("scenarios/abc123.log", False),
        ("runs/abc123.result.tmp.json", False),
        ("runs/.tmp-xyz.json", False),
        ("runs/abc123.json.corrupt", False),
        ("../evil.json", False),
        ("runs/../evil.json", False),
        ("runs/sub/abc.json", False),
        ("other/abc.json", False),
        ("runs/abc\n.json", False),
    ],
)
def test_mirrored_names(name, ok):
    assert mirrored_name(name) is ok


def test_a_push_uploads_only_changed_state_files(tmp_path):
    for f in ("runs/a1.json", "runs/a1.result.json", "runs/.tmp-zz.json", "runs/a1.json.corrupt", "scenarios/s1.json"):
        (tmp_path / f).parent.mkdir(exist_ok=True)
        (tmp_path / f).write_text("{}")
    sent: dict = {}
    first = [n for n, _ in changed_files(tmp_path, sent)]
    assert sorted(first) == ["runs/a1.json", "runs/a1.result.json", "scenarios/s1.json"]
    for n, p in changed_files(tmp_path, sent):
        st = p.stat()
        sent[n] = (st.st_mtime_ns, st.st_size)
    assert changed_files(tmp_path, sent) == []
    (tmp_path / "runs/a1.json").write_text('{"changed": true}')
    assert [n for n, _ in changed_files(tmp_path, sent)] == ["runs/a1.json"]


# ── atomic writes ──
def test_a_failed_write_leaves_no_temp_file_and_keeps_the_old_content(tmp_path):
    store = Store(tmp_path)
    path = tmp_path / "runs" / "r1.json"
    store._write(path, {"ok": 1})
    with pytest.raises(ValueError):
        store._write(path, {"bad": float("nan")})  # NaN is not JSON
    assert json.loads(path.read_text()) == {"ok": 1}
    assert not list((tmp_path / "runs").glob(".tmp-*"))


# ── scenarios: lock and ETag ──
def test_replace_scenario_with_a_stale_etag_is_refused(tmp_path):
    store = Store(tmp_path)
    meta = store.save_scenario(envelope("demand"))
    etag = store.scenario_etag(meta["id"])
    store.replace_scenario(meta["id"], envelope("demand"), etag)  # fresh etag: fine
    with pytest.raises(PreconditionFailed):
        store.replace_scenario(meta["id"], envelope("demand"), etag)  # the first replace changed it
    assert store.replace_scenario("nope", envelope("demand"), None) is None
    assert store.replace_scenario(meta["id"], envelope("demand"), None)  # no If-Match: unconditional


def test_if_match_over_http(tmp_path):
    with make_client(tmp_path) as c:
        sid = c.post("/api/scenarios", json=envelope("demand")).json()["id"]
        got = c.get(f"/api/scenarios/{sid}")
        etag = got.headers["etag"]
        ok = c.put(f"/api/scenarios/{sid}", json=envelope("demand"), headers={"If-Match": etag})
        assert ok.status_code == 200 and ok.headers["etag"] != etag
        stale = c.put(f"/api/scenarios/{sid}", json=envelope("demand"), headers={"If-Match": etag})
        assert stale.status_code == 412
        assert c.put(f"/api/scenarios/{sid}", json=envelope("demand")).status_code == 200
        assert c.put("/api/scenarios/missing", json=envelope("demand")).status_code == 404


# ── auth ──
def test_a_non_ascii_token_is_401_not_500(tmp_path):
    with make_client(tmp_path, run_token="secret") as c:
        r = c.post("/api/scenarios", json=envelope("demand"), headers={"X-Run-Token": "סוד".encode()})
        assert r.status_code == 401


# ── settings and docs ──
def test_a_malformed_setting_names_the_variable(monkeypatch):
    monkeypatch.setenv("RUN_KEEP", "many")
    with pytest.raises(RuntimeError, match="RUN_KEEP"):
        Settings.from_env()
    monkeypatch.setenv("RUN_KEEP", "200")
    monkeypatch.setenv("MAX_ACTIVE_RUNS", "0")
    with pytest.raises(RuntimeError, match="MAX_ACTIVE_RUNS"):
        Settings.from_env()
    assert _env("NOT_SET_ANYWHERE", int, 7) == 7


def test_docs_are_off_on_cloud_run_only(tmp_path, monkeypatch):
    with make_client(tmp_path / "a") as c:
        assert c.get("/docs").status_code == 200 and c.get("/openapi.json").status_code == 200
    monkeypatch.setenv("K_SERVICE", "energy")
    with make_client(tmp_path / "b", run_token="t") as c:
        assert c.get("/docs").status_code == 404
        assert c.get("/openapi.json").status_code == 404
        assert c.get("/api/health").status_code == 200


# ── migration ──
def test_v1_supply_with_an_unknown_preset_name_is_422_not_a_file_read(tmp_path):
    bad = {"id": "x", "name": "n", "sources": [], "fillPriority": [], "preset": "../../../etc/passwd"}
    with pytest.raises(ValueError):
        migrate_supply_v1(bad)
    env = {"schema": "energy-dashboard/v1", "kind": "supply", "savedAt": "2026-01-01T00:00:00Z", "data": bad}
    with make_client(tmp_path) as c:
        assert c.post("/api/scenarios", json=env).status_code == 422


# ── request bodies ──
def test_an_unknown_field_in_a_compute_request_is_422(client):
    r = client.post("/api/series", json={**pair(), "extra": 1})
    assert r.status_code == 422


def test_nan_and_a_huge_growth_rate_are_422(client):
    p = pair()
    huge = json.loads(json.dumps(p))
    huge["demand"]["sectors"][0]["growthRate"] = 1e300
    assert client.post("/api/series", json=huge).status_code == 422
    raw = json.dumps(p).replace('"growthRate": 0.', '"growthRate": NaN, "x": 0.', 1)
    assert client.post("/api/series", content=raw, headers={"Content-Type": "application/json"}).status_code == 422


def test_an_unknown_sector_or_source_is_reported_as_a_warning(client):
    from energy_model.osemosys.build import request_warnings

    p = pair()
    assert request_warnings(p["demand"], p["supply"]) == []
    d = json.loads(json.dumps(p["demand"]))
    s = json.loads(json.dumps(p["supply"]))
    d["sectors"].append({**d["sectors"][0], "key": "mystery"})
    s["sources"].append({**s["sources"][0], "key": "unobtainium"})
    w = request_warnings(d, s)
    assert len(w) == 2 and "mystery" in w[0] and "unobtainium" in w[1]


# ── health ──
def test_health_reports_a_failed_restore(tmp_path):
    class Broken:
        def download(self, bucket, local_dir):
            raise OSError("no bucket")

        def upload(self, *a):
            pass

        def delete(self, *a):
            pass

    settings = Settings(state_dir=tmp_path / "s", dist_dir=tmp_path / "d", state_bucket="b")
    from fastapi.testclient import TestClient

    from api.main import create_app

    with TestClient(create_app(settings, Broken())) as c:
        assert c.get("/api/health").json()["stateRestore"] == "failed"
    with make_client(tmp_path / "ok") as c:
        assert c.get("/api/health").json()["stateRestore"] == "off"


# ── the parameters of a run with a damaged request ──
def test_parameters_of_a_run_without_a_usable_request_is_422(tmp_path):
    with make_client(tmp_path) as c:
        store: Store = c.app.state.store
        run = store.create_run({"runMode": "free"})  # no demand / supply in the stored request
        assert c.get(f"/api/osemosys/runs/{run['id']}/parameters").status_code == 422
        assert c.get("/api/osemosys/runs/nope/parameters").status_code == 404


def test_presets_still_validate_with_the_stricter_schema():
    from energy_model import schema

    for level in ("low", "medium", "high"):
        schema.DemandScenario.model_validate(demand_preset(level))
        for policy in ("reference", "declared", "tested"):
            schema.SupplyScenario.model_validate(supply_preset(level, policy))
    assert Path(__file__).exists()


# ── WP-19 ──
def test_a_request_that_cannot_become_a_model_is_422(tmp_path, monkeypatch):
    import api.routes.osemosys as routes

    def boom(*a, **k):
        raise KeyError("sector")

    monkeypatch.setattr(routes, "parameters", boom)
    with make_client(tmp_path) as c:
        c.app.state.runner.max_active = 0  # nothing may start
        assert c.post("/api/osemosys/runs", json=pair()).status_code == 422
        assert c.get("/api/osemosys/runs").json() == []  # and no run was created


def test_the_model_description_is_built_once_and_returned_as_a_copy(client):
    import api.routes.osemosys as routes

    routes._model_info.cache_clear()
    first = client.get("/api/osemosys/model").json()
    first["years"].clear()
    second = client.get("/api/osemosys/model").json()
    assert second["years"] and routes._model_info.cache_info().hits >= 1


def test_waiting_submits_are_capped(tmp_path):
    with make_client(tmp_path, run_in_request=True, run_token="t", max_waiting_requests=1) as c:
        c.app.state.runner.max_active = 0  # the run stays queued
        c.app.state.waiters.acquire()  # the only waiting slot is taken
        r = c.post("/api/osemosys/runs", json=pair(), headers={"X-Run-Token": "t"})
        assert r.status_code == 200 and r.json()["status"] == "queued"  # answered at once, not held for 30 minutes


def test_hubsync_stop_logs_how_long_the_shutdown_push_took(tmp_path, caplog):
    import logging

    from api.store import HubSync

    class Fake:
        def download(self, *a):
            pass

        def upload(self, *a):
            pass

        def delete(self, *a):
            pass

    sync = HubSync(Fake(), "b", tmp_path, every=60)
    sync.start()
    sync.mark_dirty()
    with caplog.at_level(logging.INFO, logger="energy.store"):
        sync.stop()
    assert any("shutdown sync took" in r.message for r in caplog.records)


# ── WP-20 ──
def test_the_server_version_comes_from_the_package_metadata(client):
    import importlib.metadata

    from api.main import VERSION

    assert VERSION == importlib.metadata.version("energy-model")
    assert client.get("/api/health").json()["version"] == VERSION


def test_the_unused_helpers_and_the_old_schema_are_gone():
    import importlib

    for name, attr in (
        ("energy_model.fuel", "fuel_co2"),
        ("energy_model.plan", "has_non_electric"),
        ("energy_model.units", "to_gw"),
    ):
        assert not hasattr(importlib.import_module(name), attr)
    with pytest.raises(ModuleNotFoundError):
        importlib.import_module("energy_model.schema_v1")
