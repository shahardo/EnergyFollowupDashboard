"""HubSync.flush does its network I/O without holding the lock that `mark_deleted` / `mark_dirty` take."""

from __future__ import annotations

import threading

from api.store import HubSync

WAIT = 5.0


class GateClient:
    """A bucket client whose upload / delete can block on an event or fail on demand."""

    def __init__(self):
        self.entered = threading.Event()
        self.release = threading.Event()
        self.block_upload = False
        self.fail_upload = 0
        self.fail_delete = 0
        self.uploads = 0
        self.deleted: list[list[str]] = []
        self.active = 0
        self.max_active = 0
        self._guard = threading.Lock()

    def download(self, bucket, local_dir):
        pass

    def upload(self, bucket, local_dir, message):
        with self._guard:
            self.active += 1
            self.max_active = max(self.max_active, self.active)
        try:
            self.entered.set()
            if self.block_upload:
                assert self.release.wait(WAIT)
            if self.fail_upload:
                self.fail_upload -= 1
                raise OSError("bucket unreachable")
            self.uploads += 1
        finally:
            with self._guard:
                self.active -= 1

    def delete(self, bucket, names):
        if self.fail_delete:
            self.fail_delete -= 1
            raise OSError("bucket unreachable")
        self.deleted.append(list(names))


def make_sync(tmp_path):
    client = GateClient()
    return client, HubSync(client, "b", tmp_path)


def in_thread(fn, *args):
    t = threading.Thread(target=fn, args=args, daemon=True)
    t.start()
    return t


def test_marking_does_not_wait_for_a_running_upload(tmp_path):
    client, sync = make_sync(tmp_path)
    client.block_upload = True
    sync.mark_dirty()
    flusher = in_thread(sync.flush)
    assert client.entered.wait(WAIT)
    marked = in_thread(lambda: (sync.mark_deleted(["runs/a.json"]), sync.mark_dirty()))
    marked.join(WAIT)
    assert not marked.is_alive(), "mark_deleted waited for the upload"
    client.release.set()
    flusher.join(WAIT)
    # the name marked during the upload is still queued, and the next flush deletes it
    client.block_upload = False
    assert sync.flush() is True
    assert client.deleted == [["runs/a.json"]]


def test_a_failed_upload_stays_dirty_and_the_next_flush_pushes(tmp_path):
    client, sync = make_sync(tmp_path)
    client.fail_upload = 1
    sync.mark_dirty()
    assert sync.flush() is False
    assert sync.flush() is True
    assert client.uploads == 1
    assert sync.flush() is False  # nothing changed since


def test_a_failed_delete_keeps_those_names_queued(tmp_path):
    client, sync = make_sync(tmp_path)
    client.fail_delete = 1
    sync.mark_deleted(["runs/a.json", "runs/a.log"])
    assert sync.flush() is False
    assert client.deleted == []
    assert sync.flush() is True
    assert client.deleted == [["runs/a.json", "runs/a.log"]]
    sync.mark_dirty()
    assert sync.flush() is True
    assert client.deleted == [["runs/a.json", "runs/a.log"]]  # not deleted twice


def test_a_name_marked_during_the_delete_is_not_lost(tmp_path):
    client, sync = make_sync(tmp_path)
    real_delete = client.delete

    def delete_and_mark(bucket, names):
        real_delete(bucket, names)
        sync.mark_deleted(["runs/late.json"])  # arrives while the delete call is out

    client.delete = delete_and_mark
    sync.mark_deleted(["runs/a.json"])
    assert sync.flush() is True
    client.delete = real_delete
    assert sync.flush() is True
    assert client.deleted == [["runs/a.json"], ["runs/late.json"]]


def test_two_concurrent_flushes_never_upload_at_the_same_time(tmp_path):
    client, sync = make_sync(tmp_path)
    client.block_upload = True
    sync.mark_dirty()
    first = in_thread(sync.flush)
    assert client.entered.wait(WAIT)
    sync.mark_dirty()
    second = in_thread(sync.flush)
    client.release.set()
    first.join(WAIT)
    second.join(WAIT)
    assert client.max_active == 1
    assert client.uploads == 2
