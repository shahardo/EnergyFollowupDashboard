"""Runs OSeMOSYS solves in the background: a queue, up to MAX_ACTIVE_RUNS processes at once, cancelling and a time
limit.

Every run is its own process (multiprocessing, spawn), so it can be stopped, and HiGHS's output (written from C
straight to stdout) is collected into the run's log file.
"""

from __future__ import annotations

import json
import logging
import multiprocessing as mp
import os
import sys
import threading
import time
import traceback
from collections import deque
from pathlib import Path

from .store import ERROR_MAX, Store, now_iso, short_error

log = logging.getLogger("energy.runner")

#: Seconds past the solver's time limit before the process is stopped by force.
KILL_GRACE = 60
#: Seconds between two passes of the runner loop.
LOOP_INTERVAL = 0.5
#: Seconds to wait for a child that ended on its own before its result is read.
JOIN_TIMEOUT = 5
#: Seconds a child gets to exit after `terminate()` (SIGTERM) before it is killed (SIGKILL).
TERMINATE_GRACE = 5
#: The same, when the server itself is stopping (Cloud Run gives the whole shutdown about 10 s).
SHUTDOWN_GRACE = 2


def stop_process(proc, grace: float = TERMINATE_GRACE) -> None:
    """Stops a child for good: `terminate()`, wait `grace` s, then `kill()` if it ignored that, and join it so no
    zombie is left. Never raises (a child that is already gone is fine)."""
    try:
        if proc.is_alive():
            proc.terminate()
        proc.join(timeout=grace)
        if proc.is_alive():
            log.warning("child %s ignored terminate(); killing it", getattr(proc, "pid", "?"))
            proc.kill()
            proc.join(timeout=grace)
    except Exception:  # noqa: BLE001
        log.exception("could not stop a child process")


def _child(request: dict, log_path: str, result_path: str, time_limit: float) -> None:
    """In the child process: redirects the output to a file, solves, and writes the result (or the error) as JSON.

    The output is redirected with os.dup2 so that direct C output (HiGHS) is collected too. On Windows the handle of
    stdout / stderr is sometimes invalidated when the process ends (a generic OS error, unrelated to the model),
    and then a plain print (traceback.print_exc) can itself fail and hide the real error, so the traceback is
    captured as a string and written to the result file without depending on stdout / stderr.
    """
    fd = os.open(log_path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | getattr(os, "O_BINARY", 0), 0o644)
    os.dup2(fd, 1)
    os.dup2(fd, 2)
    os.close(fd)
    # Rebind sys.stdout / sys.stderr to the redirected fds. On Windows the streams Python created at startup
    # may wrap a console handle (or none, under a service / npm wrapper) that is invalid in a spawned child,
    # which made the first print fail with "[WinError 6] The handle is invalid". Line-buffered, so the log
    # updates in real time (the default for a file is block buffering).
    sys.stdout = open(1, "w", encoding="utf-8", errors="replace", buffering=1, closefd=False)
    sys.stderr = open(2, "w", encoding="utf-8", errors="replace", buffering=1, closefd=False)
    try:
        from energy_model.osemosys.solve import run

        result = run(
            request.get("demand"),
            request.get("supply"),
            request.get("runMode", "free"),
            time_limit=time_limit,
            system=request.get("system"),
        )
    except Exception as e:  # noqa: BLE001 - reported to the user as the run's error
        tb = traceback.format_exc()
        try:
            sys.stderr.write(tb)
        except OSError:
            pass  # intentional: on Windows the redirected stderr can be invalid; the traceback is in the result anyway
        # One short line: the traceback is in the log (written above), not in a field that unauthenticated readers get.
        result = {"status": "failed", "error": short_error(f"{type(e).__name__}: {e}")}
    tmp = result_path + ".tmp"
    try:
        text = json.dumps(result, allow_nan=False)  # NaN / Infinity would not parse in the browser
    except ValueError:
        text = json.dumps({"status": "failed", "error": "the solver returned a non-finite number"})
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, result_path)


class QueueFull(Exception):
    """The queue already holds `max_queued` runs."""


class Runner:
    """The run queue and the solver processes."""

    def __init__(
        self,
        store: Store,
        max_active: int = 1,
        time_limit: float = 1800,
        on_finish=None,
        max_queued: int = 20,
        keep: int = 200,
    ):
        self.store = store
        self.max_queued = max(1, max_queued)  # runs waiting in the queue; one more raises QueueFull
        self.keep = max(1, keep)  # finished runs kept by `Store.prune_runs`
        self.max_active = max(1, max_active)
        self.time_limit = time_limit
        self.on_finish = on_finish  # called after every finished run (e.g. the push to the mirror)
        self._queue: deque[str] = deque()
        #: Runs cancelled by a request: the loop thread does their pruning and `on_finish` (a bucket push is slow, and
        #: the request that cancelled should not wait for it).
        self._cancelled: deque[str] = deque()
        self._active: dict[str, tuple[mp.Process, float]] = {}
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._ctx = mp.get_context("spawn")
        self._thread = threading.Thread(target=self._loop, name="runner", daemon=True)
        self._started = False

    def start(self) -> None:
        self._started = True
        self._thread.start()

    def _ensure_thread(self) -> None:
        """Restarts the loop thread if it died (a dead loop would leave every queued run waiting forever)."""
        if self._started and not self._stop.is_set() and not self._thread.is_alive():
            log.error("the runner thread was dead; restarting it")
            self._thread = threading.Thread(target=self._loop, name="runner", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        """Stops the loop and the running children, and marks every active and queued run failed (the text
        `Store.fail_interrupted` uses after a crash). Kept short: the whole shutdown has about 10 s on Cloud Run."""
        self._stop.set()
        if self._started:
            self._thread.join(timeout=2)
        with self._lock:
            active = list(self._active.items())
            queued = list(self._queue)
            self._active.clear()
            self._queue.clear()
        for _rid, (proc, _t) in active:
            stop_process(proc, SHUTDOWN_GRACE)
        for rid in [r for r, _p in active] + queued:
            self._fail(rid, "interrupted: the server stopped")

    def submit(self, request: dict, name: str | None = None, params: dict | None = None) -> dict:
        """Adds a run to the queue (with a display name, if any); raises QueueFull, creating nothing, if it is full.
        `params` (the model's parameters) are saved with the run before it can start, so a run is never listed
        without them."""
        with self._lock:
            if len(self._queue) >= self.max_queued:
                raise QueueFull(f"queue is full ({self.max_queued} runs waiting)")
            run = self.store.create_run(request, name)  # a small local write; under the lock so the cap is exact
            if params is not None:
                self.store.save_params(run["id"], params)
            self._queue.append(run["id"])
            self._ensure_thread()
        return run

    def queue_position(self, rid: str) -> int | None:
        """The place in the queue (0 = next), or None if not queued."""
        with self._lock:
            return list(self._queue).index(rid) if rid in self._queue else None

    def cancel(self, rid: str) -> bool:
        """Cancels a queued or running run (a running child is terminated, then killed if it ignores that, outside the
        lock). False if it already ended or does not exist. Like a finished run it is followed, on the loop thread,
        by pruning and `on_finish` (the bucket push)."""
        proc = None
        with self._lock:
            if rid in self._queue:
                self._queue.remove(rid)
            elif rid in self._active:
                proc = self._active.pop(rid)[0]
            else:
                return False
        if proc is not None:
            stop_process(proc)
            self.store.run_path(rid, ".result.tmp.json").unlink(missing_ok=True)  # the child may have written it
        self.store.update_run(rid, status="cancelled", finishedAt=now_iso())
        self._cancelled.append(rid)
        return True

    def _fail(self, rid: str, error: str) -> None:
        """Marks a run failed with a short message; never raises (the loop must go on)."""
        try:
            self.store.update_run(rid, status="failed", error=error[:ERROR_MAX], finishedAt=now_iso())
        except Exception:  # noqa: BLE001
            log.exception("could not mark run %s as failed", rid)

    def _start_next(self) -> None:
        """Starts the next queued run. A run that cannot start (corrupt file, no process) is failed, not raised."""
        rid = self._queue.popleft()
        try:
            run = self.store.get_run(rid)
            if run is None:
                log.warning("queued run %s has no readable file; skipping it", rid)
                return
            log_path = self.store.run_path(rid, ".log")
            result_path = self.store.run_path(rid, ".result.tmp.json")
            Path(log_path).write_text("", encoding="utf-8")
            proc = self._ctx.Process(
                target=_child, args=(run["request"], str(log_path), str(result_path), self.time_limit), daemon=True
            )
            proc.start()
            self._active[rid] = (proc, time.monotonic())
            self.store.update_run(rid, status="running", startedAt=now_iso())
        except Exception as e:  # noqa: BLE001
            log.exception("run %s could not be started", rid)
            self._active.pop(rid, None)
            self._fail(rid, f"could not start: {type(e).__name__}: {e}")

    def _finish(self, rid: str, proc: mp.Process, timed_out: bool) -> None:
        tmp = self.store.run_path(rid, ".result.tmp.json")
        if timed_out:
            self.store.update_run(rid, status="failed", error="time limit exceeded", finishedAt=now_iso())
        elif tmp.exists():
            result = json.loads(tmp.read_text(encoding="utf-8"))
            tmp.unlink()
            if result.get("status") == "optimal":
                self.store.save_result(rid, result)
                self.store.update_run(rid, status="done", seconds=result.get("seconds"), finishedAt=now_iso())
            else:
                err = short_error(result.get("error") or f"solver: {result.get('termination')}")
                self.store.update_run(rid, status="failed", error=self.store.redact(err), finishedAt=now_iso())
        else:
            self.store.update_run(
                rid, status="failed", error=f"solver process exited ({proc.exitcode})", finishedAt=now_iso()
            )

    def _after_finish(self, rid: str) -> None:
        """Prunes old runs, then calls `on_finish` (e.g. the bucket push, which so also deletes what was pruned).
        Never raises, and never runs under the runner's lock."""
        try:
            self.store.prune_runs(self.keep)
        except Exception:  # noqa: BLE001
            log.exception("pruning old runs failed")
        if self.on_finish:
            try:
                self.on_finish(rid)
            except Exception:  # noqa: BLE001
                log.exception("on_finish failed")

    def _loop(self) -> None:
        while not self._stop.wait(LOOP_INTERVAL):
            try:
                self._tick()
            except Exception:  # noqa: BLE001 - one bad iteration must not kill the thread
                log.exception("runner iteration failed")

    def _tick(self) -> None:
        """One pass: collect finished or timed-out runs, then start queued ones.

        Under the lock only the bookkeeping happens (detect, pop, start); joining the child, storing
        the result and `on_finish` (a bucket upload) run after it is released, so `submit`, `queue_position` and
        `cancel` never wait for I/O. A run that was popped but not yet finished is neither queued nor active, so a
        `cancel` of it answers "already finished" for those moments.
        """
        finished: list[tuple[str, mp.Process, bool]] = []
        with self._lock:
            for rid, (proc, started) in list(self._active.items()):
                timed_out = proc.is_alive() and time.monotonic() - started > self.time_limit + KILL_GRACE
                if not proc.is_alive() or timed_out:
                    self._active.pop(rid, None)  # first, so a failing _finish never leaves the run "active"
                    finished.append((rid, proc, timed_out))
            while self._queue and len(self._active) < self.max_active:
                self._start_next()
        while self._cancelled:
            self._after_finish(self._cancelled.popleft())
        for rid, proc, timed_out in finished:
            try:
                if timed_out:
                    stop_process(proc)
                else:
                    proc.join(timeout=JOIN_TIMEOUT)
                self._finish(rid, proc, timed_out)
            except Exception as e:  # noqa: BLE001 - e.g. a full disk in save_result, an unreadable result
                log.exception("finishing run %s failed", rid)
                self._fail(rid, f"could not store the result: {type(e).__name__}: {e}")
            self._after_finish(rid)
