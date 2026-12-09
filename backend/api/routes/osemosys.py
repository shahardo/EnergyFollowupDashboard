"""Background OSeMOSYS runs: submit, status, result and cancel; and the model's details."""

from __future__ import annotations

import copy
import threading
import time
from functools import lru_cache
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import model_validator

from energy_model import schema
from energy_model.data import catalog, demand_preset, supply_preset
from energy_model.osemosys.build import build_model_dict, energy_system, request_warnings
from energy_model.osemosys.params import parameters

from ..deps import get_runner, get_store, not_found, require_token
from ..runner import KILL_GRACE, QueueFull, Runner
from ..store import Store, without_request

#: Seconds between two checks of a run by a request that waits for it (RUN_IN_REQUEST).
WAIT_POLL = 0.5

router = APIRouter(prefix="/api/osemosys", tags=["osemosys"])


class RunRequest(schema.Strict):
    demand: schema.DemandScenario
    supply: schema.SupplyScenario
    #: free: the cheapest; capped: also the dashboard's maxPower; follow: the dashboard's curves are a minimum.
    runMode: Literal["free", "capped", "follow"] = "free"
    #: Overrides of the sample system (discount rate, reserve margin, carbon price path, fuel prices); none = samples.
    system: schema.SystemOverrides | None = None
    #: The run's display name (optional; trimmed like a rename).
    name: str | None = None

    @model_validator(mode="after")
    def _known_fuels(self):
        """A fuel price for a commodity the model doesn't import is a mistake in the request, not a failed run."""
        known = {f["commodity"] for f in energy_system()["fuelImports"]}
        sys = self.system
        given = set((sys and sys.fuelPrices) or {}) | set((sys and sys.fuelPricesEnd) or {})
        unknown = sorted(given - known)
        if unknown:
            raise ValueError(f"unknown fuel commodity in fuelPrices: {', '.join(unknown)}")
        return self


class RenameRequest(schema.Strict):
    #: The run's display name; empty or null removes it.
    name: str | None = None


@lru_cache
def _model_info() -> dict:
    """The model description, built once per process: the dashboard's data does not change while the server runs, and
    building the model costs seconds, so an unauthenticated route that rebuilt it per request was a cheap way to
    keep the CPU busy."""
    m = build_model_dict(demand_preset("medium"), supply_preset("medium", "declared"))
    return {
        "source": "dashboard data (src/data: scenarios, catalog.json, energySystem.json)",
        "region": energy_system()["region"],
        "years": m["time_definition"]["years"],
        "timeslices": m["time_definition"]["timeslices"],
        "commodities": [{"id": c["id"], "demand": "demand_annual" in c} for c in m["commodities"]],
        "technologies": [{"id": t["id"]} for t in m["technologies"]],
        "sectors": catalog()["sectors"],
        "sources": catalog()["sources"],
    }


@router.get("/model")
def model_info() -> dict:
    """The model built from the dashboard's data (medium demand / declared policy): years, timeslices, commodities,
    technologies."""
    return copy.deepcopy(_model_info())  # a copy: nobody gets to edit the cached one


def _view(store: Store, runner: Runner, run: dict) -> dict:
    """A run as the API shows it: no request, plus the queue position, the log tail and the run mode."""
    out = without_request(run)
    out["queuePosition"] = runner.queue_position(run["id"])
    out["log"] = store.log_tail(run["id"])
    out["runMode"] = run["request"].get("runMode")
    return out


@router.post("/runs", dependencies=[Depends(require_token)])
def submit(
    r: RunRequest, request: Request, store: Store = Depends(get_store), runner: Runner = Depends(get_runner)
) -> dict:
    """Queues a run and returns it: at once (status: queued), or when it ends if RUN_IN_REQUEST is set."""
    payload = {
        "demand": schema.dump(r.demand),
        "supply": schema.dump(r.supply),
        "runMode": r.runMode,
    }
    overrides = schema.dump(r.system) if r.system else {}
    if overrides:
        payload["system"] = overrides  # stored with the run, so the parameters and a rerun see it
    try:
        params = parameters(payload["demand"], payload["supply"], r.runMode, overrides or None)
    except (KeyError, TypeError, ValueError, AttributeError, ArithmeticError) as e:  # the request, not the server
        raise HTTPException(422, f"the scenarios cannot be turned into a model: {type(e).__name__}: {e}") from e
    try:
        # the parameters the solver gets are saved with the run (before it can start), to see later what it ran on
        run = runner.submit(payload, r.name, params)
    except QueueFull as e:
        raise HTTPException(status_code=429, detail="queue is full: wait for a run to finish") from e
    if warnings := request_warnings(payload["demand"], payload["supply"]):
        run = store.update_run(run["id"], warnings=warnings) or run  # shown with the run
    settings = request.app.state.settings
    waiters: threading.BoundedSemaphore = request.app.state.waiters
    if settings.run_in_request and waiters.acquire(blocking=False):
        # Wait here (this function runs in the thread pool) so the request stays open until the run ends: Cloud Run
        # throttles the CPU without an open request. At most `max_waiting_requests` threads wait at once; the next
        # submit is answered at once as queued (the page polls it). The wait ends at the run's own deadline: its time
        # limit plus the kill grace; a run still going then is returned as it is.
        try:
            deadline = time.monotonic() + settings.run_time_limit + KILL_GRACE
            while time.monotonic() < deadline:
                current = store.get_run(run["id"])
                if current and current["status"] not in ("queued", "running"):
                    run = current
                    break
                time.sleep(WAIT_POLL)
        finally:
            waiters.release()
    return _view(store, runner, run)


@router.get("/runs")
def list_runs(store: Store = Depends(get_store), limit: int = Query(20, ge=1, le=500)) -> list[dict]:
    """The latest runs, newest first."""
    return store.list_runs(limit)


@router.get("/runs/{rid}")
def get_run(rid: str, store: Store = Depends(get_store), runner: Runner = Depends(get_runner)) -> dict:
    """The run's status, queue position and log tail."""
    run = store.get_run(rid)
    if run is None:
        raise not_found("run")
    return _view(store, runner, run)


@router.get("/runs/{rid}/log")
def get_log(rid: str, offset: int = 0, store: Store = Depends(get_store)) -> dict:
    """The solver's output from byte `offset` (to follow it live: each call asks from where the last one ended)."""
    run = store.get_run(rid)
    if run is None:
        raise not_found("run")
    text, nxt = store.read_log(rid, offset)
    return {"text": text, "offset": nxt, "status": run["status"]}


@router.get("/runs/{rid}/parameters")
def get_parameters(rid: str, store: Store = Depends(get_store)) -> dict:
    """The run's model parameters (an older run without a file gets them computed from its request, and saved)."""
    params = store.get_params(rid)
    if params is None:
        run = store.get_run(rid)
        if run is None:
            raise not_found("run")
        req = run.get("request")
        try:
            params = parameters(req["demand"], req["supply"], req.get("runMode", "free"), req.get("system"))
        except (KeyError, TypeError, ValueError, AttributeError) as e:  # a damaged stored request: not a server error
            raise HTTPException(422, f"the run's stored request cannot be read: {type(e).__name__}") from e
        store.save_params(rid, params)  # an older run: computed once, then it is read-only like the others
    return params


@router.get("/runs/{rid}/result")
def get_result(rid: str, store: Store = Depends(get_store)) -> dict:
    """The result of a finished run."""
    result = store.get_result(rid)
    if result is None:
        raise HTTPException(404, "no result (yet)")
    return result


@router.post("/runs/{rid}/cancel", dependencies=[Depends(require_token)])
def cancel(rid: str, runner: Runner = Depends(get_runner)) -> dict:
    """Cancels a queued or running run."""
    if not runner.cancel(rid):
        raise HTTPException(409, "run is not queued or running")
    return {"cancelled": rid}


@router.patch("/runs/{rid}", dependencies=[Depends(require_token)])
def rename(
    rid: str, body: RenameRequest, store: Store = Depends(get_store), runner: Runner = Depends(get_runner)
) -> dict:
    """Renames a run (an empty name removes it)."""
    run = store.rename_run(rid, body.name)
    if run is None:
        raise not_found("run")
    return _view(store, runner, run)


@router.delete("/runs/{rid}", dependencies=[Depends(require_token)])
def delete(rid: str, store: Store = Depends(get_store)) -> dict:
    """Deletes a finished run with its result, log and parameters (also from the bucket mirror)."""
    run = store.get_run(rid)
    if run is None:
        raise not_found("run")
    if run["status"] in ("queued", "running"):
        raise HTTPException(409, "run is queued or running: cancel it first")
    store.delete_run(rid)
    return {"deleted": rid}
