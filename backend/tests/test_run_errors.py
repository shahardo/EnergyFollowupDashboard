"""A failed run's `error` is one short line, and the solver log never shows the server's absolute paths."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from api import runner as runner_mod
from api.store import Store, redact_paths, short_error

ROOT = Path(runner_mod.__file__).resolve().parents[2]


def run_child_that_raises(tmp_path, monkeypatch):
    """Runs the child's body in this process with a solver that raises, and returns the result dict."""
    import energy_model.osemosys.solve as solve

    def boom(*_a, **_k):
        raise ValueError(f"bad value in {ROOT}/backend/energy_model/osemosys/build.py")

    monkeypatch.setattr(solve, "run", boom)
    # the child redirects fds 1 and 2 and rebinds sys.stdout / sys.stderr: keep this process's fds (captured by
    # `capfd`, which stands in for the log file the real child writes to) and streams intact
    out, err = sys.stdout, sys.stderr
    monkeypatch.setattr("os.dup2", lambda *_a, **_k: None)
    log, result = tmp_path / "x.log", tmp_path / "x.result.json"
    try:
        runner_mod._child({"demand": {}, "supply": {}}, str(log), str(result), 10)
    finally:
        sys.stdout, sys.stderr = out, err
    return json.loads(result.read_text(encoding="utf-8"))


def test_a_failing_solve_gives_a_short_error_without_traceback_or_paths(tmp_path, monkeypatch, capfd):
    result = run_child_that_raises(tmp_path, monkeypatch)
    assert result["status"] == "failed"
    err = result["error"]
    assert err.startswith("ValueError: bad value")
    assert "\n" not in err and "Traceback" not in err and len(err) <= 200
    assert str(ROOT) not in err
    assert "Traceback" in capfd.readouterr().err  # the full stack goes to stderr, which is the run's log


def test_short_error_keeps_one_line_and_cuts_it():
    assert short_error("first line\nTraceback (most recent call last):\n  File x") == "first line"
    assert len(short_error("x" * 1000)) == 200
    assert short_error("") == "failed"
    assert short_error(f"cannot open {ROOT}/backend/api/store.py") == "cannot open <app>/backend/api/store.py"


def test_redact_paths_hides_the_server_layout(tmp_path):
    state = tmp_path / "state"
    text = "\n".join(
        [
            f'  File "{ROOT}/backend/energy_model/osemosys/solve.py", line 9, in run',
            f'  File "{sys.prefix}/lib/python3.12/site-packages/linopy/model.py", line 1',
            f"reading {state}/runs/abc.json",
            f"home is {Path.home()}/secret",
            "no paths in this line: 12.5 GW",
        ]
    )
    out = redact_paths(text, extra=[(str(state), "<state>")])
    for p in (str(ROOT), sys.prefix, str(state), str(Path.home())):
        assert p not in out
    assert "<app>/backend/energy_model/osemosys/solve.py" in out
    assert "<state>/runs/abc.json" in out
    assert "12.5 GW" in out


def test_read_log_and_log_tail_redact_but_offsets_follow_the_raw_bytes(tmp_path):
    store = Store(tmp_path)
    raw = f'File "{ROOT}/backend/api/runner.py"\nsecond line\n'
    store.run_path("r1", ".log").write_text(raw, encoding="utf-8")
    text, nxt = store.read_log("r1", 0)
    assert str(ROOT) not in text and "<app>" in text
    assert nxt == len(raw.encode())  # the next offset is a position in the file, not in the shortened text
    assert str(ROOT) not in store.log_tail("r1")
    assert store.read_log("r1", nxt) == ("", nxt)
