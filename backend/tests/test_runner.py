"""The run queue survives errors: a failing finish or start marks that run failed, and the loop thread lives on."""

from __future__ import annotations

import json

from api.runner import Runner
from api.store import Store


class FakeProc:
    """A child process that has already ended (or one that cannot start)."""

    def __init__(self, fail_start: bool = False):
        self.fail_start = fail_start
        self.exitcode = 0

    def start(self):
        if self.fail_start:
            raise OSError("cannot fork")

    def is_alive(self):
        return False

    def join(self, timeout=None):
        pass

    def terminate(self):
        pass


class FakeCtx:
    def __init__(self, store: Store, result: dict, fail_start_for: set[str] | None = None):
        self.store, self.result, self.fail_start_for = store, result, fail_start_for or set()
        self.started: list[str] = []

    def Process(self, target, args, daemon):  # noqa: N802 - mimics mp.Context.Process
        _request, _log, result_path, _limit = args
        rid = result_path.split("/")[-1].split(".")[0]
        if rid not in self.fail_start_for:
            self.started.append(rid)
            with open(result_path, "w", encoding="utf-8") as f:
                json.dump(self.result, f)
        return FakeProc(fail_start=rid in self.fail_start_for)


def make_runner(tmp_path, result=None, fail_start_for=None):
    store = Store(tmp_path)
    runner = Runner(store, max_active=1, time_limit=60)
    runner._ctx = FakeCtx(store, result or {"status": "optimal", "seconds": 1}, fail_start_for)
    return store, runner


def tick_until(runner: Runner, store: Store, ids: list[str], done=("done", "failed", "cancelled")):
    for _ in range(20):
        runner._tick()
        if all((store.get_run(i) or {}).get("status") in done for i in ids):
            return
    raise AssertionError({i: (store.get_run(i) or {}).get("status") for i in ids})


def test_a_result_that_cannot_be_saved_fails_that_run_and_the_next_one_still_starts(tmp_path, monkeypatch):
    store, runner = make_runner(tmp_path)
    real_save = store.save_result
    calls = []

    def flaky_save(rid, result):
        calls.append(rid)
        if len(calls) == 1:
            raise OSError("No space left on device")
        real_save(rid, result)

    monkeypatch.setattr(store, "save_result", flaky_save)
    a, b = runner.submit({"runMode": "free"}), runner.submit({"runMode": "free"})
    tick_until(runner, store, [a["id"], b["id"]])
    assert store.get_run(a["id"])["status"] == "failed"
    assert "No space left" in store.get_run(a["id"])["error"]
    assert store.get_run(b["id"])["status"] == "done"
    assert not runner._active


def test_a_run_that_cannot_start_is_failed_and_the_queue_goes_on(tmp_path):
    store, runner = make_runner(tmp_path)
    a = runner.submit({"runMode": "free"})
    runner._ctx.fail_start_for.add(a["id"])
    b = runner.submit({"runMode": "free"})
    tick_until(runner, store, [a["id"], b["id"]])
    assert store.get_run(a["id"])["status"] == "failed"
    assert store.get_run(b["id"])["status"] == "done"


def test_a_corrupt_run_file_does_not_kill_the_loop(tmp_path):
    store, runner = make_runner(tmp_path)
    a = runner.submit({"runMode": "free"})
    store.run_path(a["id"]).write_text('{"id": "trunc')  # corrupt after queueing
    b = runner.submit({"runMode": "free"})
    tick_until(runner, store, [b["id"]])
    assert store.get_run(b["id"])["status"] == "done"
    assert not runner._queue


def test_an_unexpected_error_in_one_iteration_does_not_kill_the_thread(tmp_path, monkeypatch):
    store, runner = make_runner(tmp_path)
    boom = {"n": 0}
    real = runner._tick

    def tick():
        boom["n"] += 1
        if boom["n"] == 1:
            raise RuntimeError("boom")
        real()

    monkeypatch.setattr(runner, "_tick", tick)
    a = runner.submit({"runMode": "free"})
    runner._stop.wait = lambda _t: runner._stop.is_set() or boom["n"] >= 3  # type: ignore[method-assign]
    runner._loop()  # runs on this thread until the patched wait says stop
    assert boom["n"] >= 3
    assert store.get_run(a["id"])["status"] in ("done", "running")


def test_a_dead_loop_thread_is_restarted_on_the_next_submit(tmp_path):
    store, runner = make_runner(tmp_path)
    runner.start()
    try:
        runner._stop.set()  # let the thread exit, then pretend it died unexpectedly
        runner._thread.join(timeout=5)
        runner._stop.clear()
        assert not runner._thread.is_alive()
        old = runner._thread
        runner.submit({"runMode": "free"})
        assert runner._thread is not old and runner._thread.is_alive()
    finally:
        runner.stop()


def test_a_runner_that_was_never_started_stays_stopped(tmp_path):
    _store, runner = make_runner(tmp_path)
    runner.submit({"runMode": "free"})
    assert not runner._thread.is_alive()


def test_a_blocking_on_finish_does_not_block_the_queue_calls(tmp_path):
    import threading

    store, runner = make_runner(tmp_path)
    entered, release = threading.Event(), threading.Event()

    def slow_on_finish(_rid):
        entered.set()
        assert release.wait(5)

    runner.on_finish = slow_on_finish
    a = runner.submit({"runMode": "free"})
    runner._tick()  # starts the run (its fake child has already ended); the next tick finishes it
    ticker = threading.Thread(target=runner._tick, daemon=True)
    ticker.start()
    assert entered.wait(5)  # the tick is now inside on_finish
    done = []

    def other_calls():
        b = runner.submit({"runMode": "free"})
        done.append(runner.queue_position(b["id"]))
        done.append(runner.cancel(b["id"]))

    t = threading.Thread(target=other_calls, daemon=True)
    t.start()
    t.join(5)
    assert not t.is_alive(), "submit / queue_position / cancel waited for on_finish"
    assert done == [0, True]
    release.set()
    ticker.join(5)
    assert store.get_run(a["id"])["status"] == "done"


def test_the_queue_is_capped_and_a_refused_run_leaves_no_file(tmp_path):
    import pytest

    from api.runner import QueueFull

    store, runner = make_runner(tmp_path)
    runner.max_queued = 3
    for _ in range(3):
        runner.submit({"runMode": "free"})
    with pytest.raises(QueueFull):
        runner.submit({"runMode": "free"})
    assert len(store.list_runs(100)) == 3


def test_a_finished_run_prunes_the_old_ones_before_on_finish(tmp_path):
    store, runner = make_runner(tmp_path)
    runner.keep = 2
    seen = []
    runner.on_finish = lambda _rid: seen.append(len(store.list_runs(100)))
    ids = [runner.submit({"runMode": "free"})["id"] for _ in range(4)]
    for _ in range(40):
        runner._tick()
    assert len(seen) == 4
    assert seen[-1] == 2  # the push that follows the last run already sees the pruned state
    assert [r["id"] for r in store.list_runs(10)] == ids[::-1][:2]


# ── WP-19: stopping children, cancel, shutdown, params ──
class StubbornProc(FakeProc):
    """A child that ignores terminate() and dies only on kill()."""

    def __init__(self):
        super().__init__()
        self.alive, self.terminated, self.killed, self.pid = True, 0, 0, 4242

    def is_alive(self):
        return self.alive

    def terminate(self):
        self.terminated += 1

    def kill(self):
        self.killed += 1
        self.alive = False


def test_stop_process_kills_a_child_that_ignores_terminate():
    from api.runner import stop_process

    proc = StubbornProc()
    stop_process(proc, grace=0)
    assert proc.terminated == 1 and proc.killed == 1 and not proc.alive


def test_cancelling_a_running_run_kills_it_cleans_up_and_calls_on_finish(tmp_path):
    store, runner = make_runner(tmp_path)
    finished: list[str] = []
    runner.on_finish = finished.append
    run = runner.submit({"runMode": "free"})
    proc = StubbornProc()
    runner._queue.clear()
    runner._active[run["id"]] = (proc, 0.0)
    store.update_run(run["id"], status="running")
    tmp = store.run_path(run["id"], ".result.tmp.json")
    tmp.write_text("{}")
    assert runner.cancel(run["id"]) is True
    assert proc.killed == 1
    assert not tmp.exists()
    assert store.get_run(run["id"])["status"] == "cancelled"
    assert finished == []  # the request does not wait for the push ...
    runner._tick()
    assert finished == [run["id"]]  # ... the loop thread does it


def test_stop_marks_queued_runs_failed_too(tmp_path):
    store, runner = make_runner(tmp_path)
    queued = runner.submit({"runMode": "free"})
    running = runner.submit({"runMode": "free"})
    runner._queue.remove(running["id"])
    runner._active[running["id"]] = (StubbornProc(), 0.0)
    runner.stop()
    for rid in (queued["id"], running["id"]):
        run = store.get_run(rid)
        assert run["status"] == "failed" and "server stopped" in run["error"]
    assert not runner._queue and not runner._active


def test_params_are_saved_before_the_run_is_queued(tmp_path):
    store, runner = make_runner(tmp_path)
    run = runner.submit({"runMode": "free"}, None, {"system": {"x": 1}})
    assert store.get_params(run["id"]) == {"system": {"x": 1}}  # no tick has run yet


def test_fail_interrupted_covers_every_run_file(tmp_path):
    store = Store(tmp_path)
    ids = [store.create_run({"runMode": "free"})["id"] for _ in range(25)]
    assert len(store.list_runs(limit=5)) == 5
    assert store.fail_interrupted() == 25
    assert all(store.get_run(i)["status"] == "failed" for i in ids)


# ── the log is read by bytes ──
def test_read_log_follows_bytes_and_never_splits_a_character(tmp_path):
    store = Store(tmp_path)
    p = store.run_path("r1", ".log")
    p.write_bytes("שלום".encode() + b"\xff\xfe!" + "é".encode()[:1])  # Hebrew, two invalid bytes, half of an é
    text, nxt = store.read_log("r1", 0)
    assert text == "שלום��!"  # the invalid bytes are replaced, the half character waits
    assert nxt == len("שלום".encode()) + 3
    with p.open("ab") as f:
        f.write("é".encode()[1:] + b"\n")
    text, nxt2 = store.read_log("r1", nxt)
    assert text == "é\n" and nxt2 == p.stat().st_size
    assert store.read_log("r1", nxt2) == ("", nxt2)
