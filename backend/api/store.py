"""The server state: saved scenarios and OSeMOSYS runs, as JSON files in a folder, with an optional mirror in a Google
Cloud Storage bucket.

Why files and not SQLite: the mirror uploads the folder while the server runs, and a JSON file written atomically (a
temp file, then a rename)
is always whole, while a SQLite file uploaded mid-write can be corrupt.

The folder:
    scenarios/<id>.json        the saved file's envelope (energy-dashboard/v2) and its meta
    runs/<id>.json             a run's request, status and times
    runs/<id>.result.json      the result (when it ended)
    runs/<id>.params.json      the model parameters the solver got (demand, costs, lifetimes...)
    runs/<id>.log              the solver's output
"""

from __future__ import annotations

import codecs
import json
import logging
import os
import re
import sys
import tempfile
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Protocol

log = logging.getLogger("energy.store")

_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
#: The blobs the mirror restores and uploads: scenarios/<id>.json and runs/<id> + one of the run suffixes below.
_MIRRORED = {
    "scenarios": (".json",),
    "runs": (".json", ".result.json", ".log", ".params.json"),
}
#: Terminal colour and cursor codes (linopy's progress bars) that a browser does not show.
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
#: The most log bytes in one read.
LOG_CHUNK = 256 * 1024
#: `log_tail` reads at most this many bytes from the end of the log.
TAIL_BYTES = 64 * 1024
#: The files of a run (runs/<id><suffix>).
RUN_SUFFIXES = (".json", ".result.json", ".log", ".params.json", ".result.tmp.json")
#: Suffix of a state file that could not be parsed: it is renamed so it is never listed, read or uploaded.
CORRUPT_SUFFIX = ".corrupt"
#: The longest run name.
RUN_NAME_MAX = 80


#: The longest `error` a run reports (one line; the full traceback is in the run's log).
ERROR_MAX = 200
APP_ROOT = Path(__file__).resolve().parents[2]


def _path_markers(extra: tuple[tuple[str, str], ...] | list[tuple[str, str]] = ()) -> list[tuple[str, str]]:
    """The absolute paths that must not reach a reader, longest first (so `<root>/.venv` wins over `<root>`)."""
    found = [(str(APP_ROOT), "<app>"), (sys.prefix, "<python>"), (sys.base_prefix, "<python>")]
    found += [(str(Path.home()), "<home>"), (tempfile.gettempdir(), "<tmp>"), *extra]
    return sorted({(p, m) for p, m in found if len(p) > 4}, key=lambda pm: len(pm[0]), reverse=True)


def redact_paths(text: str, extra: tuple[tuple[str, str], ...] | list[tuple[str, str]] = ()) -> str:
    """Replaces the server's absolute paths (app, Python, home, temp, `extra`) with short markers like `<app>`."""
    for path, marker in _path_markers(extra):
        text = text.replace(path, marker).replace(path.replace("/", "\\"), marker)
    return text


def short_error(message: str) -> str:
    """A run's error as shown to readers: the first line, paths redacted, at most ERROR_MAX characters."""
    line = next((ln.strip() for ln in (message or "").splitlines() if ln.strip()), "")
    return redact_paths(line)[:ERROR_MAX] or "failed"


#: Characters of a new scenario / run id (well inside the 64 `valid_id` allows).
ID_LENGTH = 12


def new_id() -> str:
    """A short id for a scenario or a run."""
    return uuid.uuid4().hex[:ID_LENGTH]


def valid_id(i: str) -> bool:
    """An id that is safe as a file name."""
    return bool(_ID.fullmatch(i))  # fullmatch: `$` would also accept a trailing newline


def _parse_time(value: str) -> datetime:
    """A stored `createdAt` as an aware datetime; an unparsable one counts as very old."""
    try:
        t = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return datetime.min.replace(tzinfo=UTC)
    return t if t.tzinfo else t.replace(tzinfo=UTC)


def without_request(run: dict) -> dict:
    """A run as shown to readers: everything but the (large) request."""
    return {k: v for k, v in run.items() if k != "request"}


def now_iso() -> str:
    """The current time in UTC, ISO 8601 with microseconds (so that sorting by time is stable)."""
    return datetime.now(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


def mirrored_name(name: str) -> bool:
    """Whether a bucket blob / local file (`runs/<id>.json`, `scenarios/<id>.json`, ...) belongs to the state: a safe id
    and one of the known suffixes. Anything else (`.tmp-*`, `.corrupt`, `../x`, nested paths) is neither restored nor
    pushed."""
    folder, _, base = name.partition("/")
    suffixes = _MIRRORED.get(folder)
    if suffixes is None or "/" in base:
        return False
    return any(base.endswith(x) and valid_id(base[: -len(x)]) for x in suffixes)


def _stamp(path: Path) -> tuple[int, int]:
    """(mtime_ns, size): what tells a file changed since it was last pushed."""
    st = path.stat()
    return st.st_mtime_ns, st.st_size


def changed_files(local_dir: Path, sent: dict[str, tuple[int, int]]) -> list[tuple[str, Path]]:
    """The state files to push: the mirrored names only, and only those whose (mtime, size) differs from `sent`."""
    out = []
    for folder in _MIRRORED:
        for path in sorted((local_dir / folder).glob("*")):
            name = f"{folder}/{path.name}"
            if path.is_file() and mirrored_name(name):
                try:
                    if sent.get(name) != _stamp(path):
                        out.append((name, path))
                except OSError:  # deleted between the listing and the stat
                    continue
    return out


class PreconditionFailed(Exception):
    """An `If-Match` did not match the stored scenario."""


class HubClient(Protocol):
    """What the mirror needs from the storage (replaced by a fake in tests)."""

    def download(self, bucket: str, local_dir: Path) -> None: ...

    def upload(self, bucket: str, local_dir: Path, message: str) -> None: ...

    def delete(self, bucket: str, names: list[str]) -> None: ...


class GcsClient:
    """The real HubClient: a Google Cloud Storage bucket in the same project as Cloud Run (access through the
    service's own service account, no token; the bucket needs roles/storage.objectAdmin, see
    deploy/cloud-run/SETUP.md)."""

    def __init__(self):
        from google.cloud import storage

        self.client = storage.Client()
        #: name -> stamp of what the bucket holds (restored or pushed), so a push uploads only what changed.
        self._sent: dict[str, tuple[int, int]] = {}

    def download(self, bucket: str, local_dir: Path) -> None:
        for blob in self.client.bucket(bucket).list_blobs():
            if not mirrored_name(blob.name):  # never write a path the state does not use (`../x`, nested, temp files)
                log.warning("skipping unexpected blob %r in the state bucket", blob.name)
                continue
            dest = local_dir / blob.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            blob.download_to_filename(str(dest))
            self._sent[blob.name] = _stamp(dest)

    def upload(self, bucket: str, local_dir: Path, message: str) -> None:
        bkt = self.client.bucket(bucket)
        for name, path in changed_files(local_dir, self._sent):
            stamp = _stamp(path)
            bkt.blob(name).upload_from_filename(str(path))
            self._sent[name] = stamp

    def delete(self, bucket: str, names: list[str]) -> None:
        """Deletes these blobs (paths relative to the state folder); ones already gone are ignored."""
        from google.api_core.exceptions import NotFound

        bkt = self.client.bucket(bucket)
        for name in names:
            self._sent.pop(name, None)
            try:
                bkt.blob(name).delete()
            except NotFound:
                pass  # intentional: already gone is the state we want


class HubSync:
    """A mirror of the state folder in the bucket: restored at start, pushed every `every` seconds when something
    changed, and right after a run and at shutdown."""

    def __init__(self, client: HubClient, bucket: str, folder: Path, every: float = 300):
        self.client, self.bucket, self.folder, self.every = client, bucket, folder, every
        self._dirty = False
        #: Files deleted locally (paths relative to the folder) that still have to be deleted from the bucket.
        self._deleted: set[str] = set()
        #: Guards `_dirty` and `_deleted` only; never held across a network call.
        self._lock = threading.Lock()
        #: Serialises flushers (a periodic push, a run's push and the shutdown push); held across the network calls.
        self._flush_lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def restore(self) -> None:
        """Downloads the saved state (before the server starts writing)."""
        self.client.download(self.bucket, self.folder)

    def mark_dirty(self) -> None:
        """There is a change that has not been pushed yet."""
        self._dirty = True

    def mark_deleted(self, names: list[str]) -> None:
        """Files deleted locally: delete them from the bucket on the next push, or restore would bring them back."""
        with self._lock:
            self._deleted.update(names)
        self._dirty = True

    def flush(self, message: str = "sync") -> bool:
        """Pushes now, if anything changed (deletions first). Returns True if pushed."""
        with self._flush_lock:
            with self._lock:  # a snapshot: `mark_*` calls arriving during the network calls wait for the next push
                if not self._dirty:
                    return False
                self._dirty = False
                pending = sorted(self._deleted)
            try:
                if pending:
                    self.client.delete(self.bucket, pending)
                    with self._lock:
                        self._deleted.difference_update(pending)
                self.client.upload(self.bucket, self.folder, message)
                return True
            except Exception:  # noqa: BLE001 - a failed push is retried on the next round
                log.exception("push to %s failed", self.bucket)
                self._dirty = True
                return False

    def start(self) -> None:
        """Periodic push in the background."""

        def loop() -> None:
            while not self._stop.wait(self.every):
                self.flush("periodic sync")

        self._thread = threading.Thread(target=loop, name="hub-sync", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        """Stops the background thread and pushes what is left."""
        t0 = time.monotonic()
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=3)
        self.flush("shutdown sync")
        # Cloud Run gives the whole shutdown about 10 s (runner stop + this): the time is logged so it can be watched.
        log.info("shutdown sync took %.1f s", time.monotonic() - t0)


class Store:
    """The scenarios and runs in a folder; every write is atomic and marks the mirror (if any) as dirty."""

    def __init__(self, folder: Path, sync: HubSync | None = None):
        self.folder = folder
        self.sync = sync
        (folder / "scenarios").mkdir(parents=True, exist_ok=True)
        (folder / "runs").mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        #: One lock per scenario id, so two replaces of the same scenario are serialised (`_scenario_lock`).
        self._scenario_locks: dict[str, threading.Lock] = {}
        #: Run summaries (no `request`) by file, with the (mtime_ns, size) they were read at; guarded by `_cache_lock`.
        self._run_cache: dict[Path, tuple[tuple[int, int], dict]] = {}
        self._cache_lock = threading.Lock()

    # ── helpers ──
    def _write(self, path: Path, data: Any) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".json")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, allow_nan=False)  # NaN / Infinity are not JSON
                f.flush()
                os.fsync(f.fileno())  # the bytes are on disk before the rename makes them the file
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)  # a failed write leaves no `.tmp-*` behind
            raise
        with self._cache_lock:
            self._run_cache.pop(path, None)  # the stat key could miss two writes inside one timestamp tick
        if self.sync:
            self.sync.mark_dirty()

    @staticmethod
    def _read(path: Path) -> Any | None:
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return None
        except (ValueError, OSError):  # truncated / partial JSON (a crash mid-write), bad encoding, unreadable file
            log.exception("state file %s is unreadable; quarantining it", path)
            try:
                path.replace(path.with_name(path.name + CORRUPT_SUFFIX))
            except OSError:
                log.exception("could not quarantine %s", path)
            return None

    def redact(self, text: str) -> str:
        """`redact_paths` that also hides this store's own folder."""
        return redact_paths(text, [(str(self.folder), "<state>"), (str(self.folder.resolve()), "<state>")])

    # ── scenarios ──
    def save_scenario(self, envelope: dict, scenario_id: str | None = None) -> dict:
        """Saves a file envelope (demand / supply / projects) and returns its meta."""
        sid = scenario_id or new_id()
        meta = {
            "id": sid,
            "kind": envelope["kind"],
            "name": envelope["data"].get("name", ""),
            "savedAt": envelope.get("savedAt") or now_iso(),
            "storedAt": now_iso(),
        }
        self._write(self.folder / "scenarios" / f"{sid}.json", {"meta": meta, "file": envelope})
        return meta

    def _scenario_lock(self, sid: str) -> threading.Lock:
        with self._lock:
            return self._scenario_locks.setdefault(sid, threading.Lock())

    def scenario_etag(self, sid: str) -> str | None:
        """The entity tag of a stored scenario (its `storedAt`, unique per write), or None if there is none."""
        row = self._read(self.folder / "scenarios" / f"{sid}.json") if valid_id(sid) else None
        stored = row.get("meta", {}).get("storedAt") if isinstance(row, dict) else None
        return f'"{stored}"' if stored else None

    def replace_scenario(self, sid: str, envelope: dict, if_match: str | None = None) -> dict | None:
        """Replaces a stored scenario. None = there is none; `PreconditionFailed` = `if_match` is not its current etag
        (somebody saved over it since it was read). The check and the write happen under the scenario's own lock."""
        with self._scenario_lock(sid):
            current = self.scenario_etag(sid)
            if current is None:
                return None
            if if_match is not None and if_match.strip() not in ("*", current):
                raise PreconditionFailed(sid)
            return self.save_scenario(envelope, sid)

    def list_scenarios(self) -> list[dict]:
        """The meta of every scenario, newest first."""
        rows = [self._read(p) for p in (self.folder / "scenarios").glob("*.json") if valid_id(p.stem)]
        metas = [r["meta"] for r in rows if isinstance(r, dict) and isinstance(r.get("meta"), dict)]
        return sorted((m for m in metas if "storedAt" in m), key=lambda m: m["storedAt"], reverse=True)

    def get_scenario(self, sid: str) -> dict | None:
        """The stored envelope, or None."""
        row = self._read(self.folder / "scenarios" / f"{sid}.json") if valid_id(sid) else None
        return row["file"] if isinstance(row, dict) and "file" in row else None

    def delete_scenario(self, sid: str) -> bool:
        """Deletes a scenario. Returns False if there was none."""
        p = self.folder / "scenarios" / f"{sid}.json"
        if not valid_id(sid) or not p.exists():
            return False
        p.unlink()
        if self.sync:
            self.sync.mark_deleted([f"scenarios/{sid}.json"])
        return True

    # ── runs ──
    def run_path(self, rid: str, suffix: str = ".json") -> Path:
        """The path of one of a run's files."""
        return self.folder / "runs" / f"{rid}{suffix}"

    def create_run(self, request: dict, name: str | None = None) -> dict:
        """A new queued run, with a display name if given (cut to RUN_NAME_MAX; empty = no name)."""
        run = {
            "id": new_id(),
            "status": "queued",
            "createdAt": now_iso(),
            "runMode": request.get("runMode"),
            "request": request,
        }
        name = (name or "").strip()[:RUN_NAME_MAX]
        if name:
            run["name"] = name
        self._write(self.run_path(run["id"]), run)
        return run

    def update_run(self, rid: str, **fields: Any) -> dict | None:
        """Updates fields of a run."""
        with self._lock:
            run = self.get_run(rid)
            if run is None:
                return None
            run.update(fields)
            self._write(self.run_path(rid), run)
            return run

    def get_run(self, rid: str) -> dict | None:
        """The run, or None."""
        return self._read(self.run_path(rid)) if valid_id(rid) else None

    def delete_run(self, rid: str) -> bool:
        """Deletes a run and its result, log and parameters (here and, on the next push, in the bucket).
        Returns False if there was no such run."""
        if not valid_id(rid) or not self.run_path(rid).exists():
            return False
        names = []
        with self._lock:
            for suffix in RUN_SUFFIXES:
                p = self.run_path(rid, suffix)
                if p.exists():
                    p.unlink()
                    names.append(f"runs/{p.name}")
        if self.sync:
            self.sync.mark_deleted(names)
        return True

    def rename_run(self, rid: str, name: str | None) -> dict | None:
        """Gives a run a display name (trimmed to RUN_NAME_MAX; empty = no name). None if there is no such run."""
        name = (name or "").strip()[:RUN_NAME_MAX]
        with self._lock:
            run = self.get_run(rid)
            if run is None:
                return None
            if name:
                run["name"] = name
            else:
                run.pop("name", None)
            self._write(self.run_path(rid), run)
            return run

    def _run_summaries(self) -> list[dict]:
        """Every run's summary (no `request`), newest first. Only a file that changed since the last call (by
        mtime and size, or by a write through this store) is parsed again, so polling does not re-read them all."""
        summaries: list[dict] = []
        seen: set[Path] = set()
        for p in (self.folder / "runs").glob("*.json"):  # only runs/<id>.json (not results, temp files or logs)
            if not valid_id(p.stem):
                continue
            try:
                st = p.stat()
            except OSError:
                continue
            seen.add(p)
            key = (st.st_mtime_ns, st.st_size)
            with self._cache_lock:
                hit = self._run_cache.get(p)
            if hit and hit[0] == key:
                summaries.append(hit[1])
                continue
            run = self._read(p)
            if isinstance(run, dict) and "createdAt" in run:
                summary = without_request(run)
                with self._cache_lock:
                    self._run_cache[p] = (key, summary)
                summaries.append(summary)
        with self._cache_lock:
            for gone in set(self._run_cache) - seen:
                del self._run_cache[gone]
        return sorted(summaries, key=lambda r: r["createdAt"], reverse=True)

    def list_runs(self, limit: int = 20) -> list[dict]:
        """The latest runs (without the full request)."""
        return [dict(r) for r in self._run_summaries()[:limit]]

    def prune_runs(self, keep: int = 200, named_days: float = 30) -> int:
        """Deletes the oldest finished runs beyond the newest `keep` (here and, on the next push, in the bucket),
        except runs that have a name and are younger than `named_days`. Queued and running runs are never touched.
        Returns how many were deleted."""
        finished = [r for r in self._run_summaries() if r.get("status") not in ("queued", "running")]
        cutoff = datetime.now(UTC) - timedelta(days=named_days)
        removed = 0
        for r in finished[keep:]:
            if r.get("name") and _parse_time(r["createdAt"]) >= cutoff:
                continue
            removed += bool(self.delete_run(r["id"]))
        return removed

    def save_result(self, rid: str, result: dict) -> None:
        """A run's result."""
        self._write(self.run_path(rid, ".result.json"), result)

    def get_result(self, rid: str) -> dict | None:
        """The result, or None."""
        return self._read(self.run_path(rid, ".result.json")) if valid_id(rid) else None

    def log_tail(self, rid: str, lines: int = 40) -> str:
        """The end of the solver's output."""
        p = self.run_path(rid, ".log")
        if not valid_id(rid) or not p.exists():
            return ""
        with p.open("rb") as f:  # only the end of the file: a solver log can be tens of MB
            size = f.seek(0, os.SEEK_END)
            start = max(0, size - TAIL_BYTES)
            f.seek(start)
            data = f.read()
        rows = data.decode("utf-8", errors="replace").splitlines()
        if start > 0 and rows:
            rows = rows[1:]  # the first line began before the window
        return self.redact("\n".join(rows[-lines:]))

    def read_log(self, rid: str, offset: int = 0) -> tuple[str, int]:
        """The solver's output from byte `offset` (up to LOG_CHUNK bytes), without terminal colour codes; and the next
        offset."""
        p = self.run_path(rid, ".log")
        if not valid_id(rid) or not p.exists():
            return "", 0
        start = max(0, offset)
        with p.open("rb") as f:
            f.seek(start)
            data = f.read(LOG_CHUNK)
        # An incremental decoder holds back a multi-byte character cut by the chunk end (it arrives in the next
        # read); bytes that are not UTF-8 at all become U+FFFD. The next offset counts the bytes really consumed.
        decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
        text = decoder.decode(data, final=False)
        pending = len(decoder.getstate()[0])
        return self.redact(ANSI.sub("", text)), start + len(data) - pending

    def save_params(self, rid: str, params: dict) -> None:
        """A run's model parameters (what the solver got)."""
        self._write(self.run_path(rid, ".params.json"), params)

    def get_params(self, rid: str) -> dict | None:
        """A run's model parameters, or None."""
        return self._read(self.run_path(rid, ".params.json")) if valid_id(rid) else None

    def fail_interrupted(self) -> int:
        """Runs left queued or running by a previous start (the server restarted): marked failed."""
        n = 0
        for r in self._run_summaries():  # every run file, not just the newest N
            if r.get("status") in ("queued", "running"):
                self.update_run(
                    r["id"], status="failed", error="interrupted: the server restarted", finishedAt=now_iso()
                )
                n += 1
        return n
