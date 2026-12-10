"""Bounded state: old runs are pruned, listing does not re-read unchanged files, the log tail reads only the end."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

from api.store import HubSync, Store


class Recorder:
    def __init__(self):
        self.deleted: list[str] = []

    def download(self, bucket, local_dir):
        pass

    def upload(self, bucket, local_dir, message):
        pass

    def delete(self, bucket, names):
        self.deleted += names


def iso(days_ago: float) -> str:
    return (datetime.now(UTC) - timedelta(days=days_ago)).isoformat(timespec="microseconds").replace("+00:00", "Z")


def put_run(store: Store, rid: str, days_ago: float, status="done", name=None):
    run = {"id": rid, "status": status, "createdAt": iso(days_ago), "request": {"big": "x" * 50}}
    if name:
        run["name"] = name
    (store.folder / "runs" / f"{rid}.json").write_text(json.dumps(run), encoding="utf-8")
    for suffix in (".result.json", ".log"):
        (store.folder / "runs" / f"{rid}{suffix}").write_text("{}", encoding="utf-8")


def ids(store: Store, limit=1000) -> list[str]:
    return [r["id"] for r in store.list_runs(limit)]


def test_prune_keeps_the_newest_and_named_recent_runs_and_never_active_ones(tmp_path):
    rec = Recorder()
    store = Store(tmp_path, HubSync(rec, "b", tmp_path))
    for i in range(10):
        put_run(store, f"r{i:02d}", days_ago=10 - i)  # r09 is the newest
    put_run(store, "named-new", days_ago=20, name="keep me")  # old by rank, but named and younger than 30 days
    put_run(store, "named-old", days_ago=40, name="too old")  # named, but older than 30 days
    put_run(store, "active-old", days_ago=90, status="running")
    put_run(store, "queued-old", days_ago=95, status="queued")
    removed = store.prune_runs(keep=3, named_days=30)
    left = set(ids(store))
    assert {"r09", "r08", "r07", "named-new", "active-old", "queued-old"} <= left
    assert not ({"r00", "r05", "r06", "named-old"} & left)
    assert removed == 8  # r00..r06 and named-old
    assert not (tmp_path / "runs" / "r00.log").exists()
    assert "runs/r00.json" in store.sync._deleted | set(rec.deleted)
    assert store.prune_runs(keep=3, named_days=30) == 0  # nothing more to do


def test_list_runs_does_not_reread_unchanged_files(tmp_path, monkeypatch):
    store = Store(tmp_path)
    for i in range(5):
        put_run(store, f"r{i}", days_ago=5 - i)
    first = store.list_runs(20)
    assert [r["id"] for r in first] == ["r4", "r3", "r2", "r1", "r0"]
    assert all("request" not in r for r in first)
    reads = []
    real = Store._read
    monkeypatch.setattr(Store, "_read", staticmethod(lambda p: (reads.append(p), real(p))[1]))
    assert ids(store) == ["r4", "r3", "r2", "r1", "r0"]
    assert reads == [], "an unchanged run file was parsed again"
    store.update_run("r2", status="failed", error="x")
    assert next(r for r in store.list_runs(20) if r["id"] == "r2")["status"] == "failed"
    assert len(reads) >= 1


def test_list_runs_notices_new_and_removed_files(tmp_path):
    store = Store(tmp_path)
    put_run(store, "a", days_ago=2)
    assert ids(store) == ["a"]
    put_run(store, "b", days_ago=1)
    assert ids(store) == ["b", "a"]
    store.delete_run("a")
    assert ids(store) == ["b"]


def test_log_tail_reads_only_the_end_of_a_huge_log(tmp_path, monkeypatch):
    store = Store(tmp_path)
    put_run(store, "big", days_ago=1)
    log = tmp_path / "runs" / "big.log"
    with log.open("w", encoding="utf-8") as f:
        for i in range(400_000):  # about 20 MB
            f.write(f"solver line {i:07d} ........................\n")
    assert log.stat().st_size >= 18_000_000

    def no_full_read(self, *a, **k):
        raise AssertionError("the whole log was read")

    monkeypatch.setattr(Path, "read_text", no_full_read)
    tail = store.log_tail("big", 3)
    assert tail.splitlines() == [f"solver line {i:07d} ........................" for i in (399_997, 399_998, 399_999)]
    assert store.log_tail("big", 40).count("\n") == 39


def test_log_tail_of_a_short_log_and_a_missing_one(tmp_path):
    store = Store(tmp_path)
    put_run(store, "s", days_ago=1)
    (tmp_path / "runs" / "s.log").write_text("one\ntwo\nthree\n", encoding="utf-8")
    assert store.log_tail("s", 2) == "two\nthree"
    assert store.log_tail("s", 10) == "one\ntwo\nthree"
    assert store.log_tail("nope") == ""
