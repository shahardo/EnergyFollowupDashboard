"""Scenarios saved on the server: the same envelope as the dashboard's JSON files (energy-dashboard/v2; v1 is
converted on save)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Response
from pydantic import Field, TypeAdapter, ValidationError

from energy_model import schema
from energy_model.migrate import migrate_file

from ..deps import get_store, not_found, require_token
from ..store import PreconditionFailed, Store

router = APIRouter(prefix="/api/scenarios", tags=["scenarios"])

Envelope = Annotated[schema.DemandFile | schema.SupplyFile | schema.ProjectsFile, Field(discriminator="kind")]
_ENVELOPE = TypeAdapter(Envelope)


@router.get("")
def list_scenarios(store: Store = Depends(get_store)) -> list[dict]:
    """Every saved scenario (its meta), newest first."""
    return store.list_scenarios()


@router.get("/{sid}")
def get_scenario(sid: str, response: Response, store: Store = Depends(get_store)) -> dict:
    """The stored envelope, as a file that was opened; the `ETag` header is what a later PUT can send as `If-Match`."""
    env = store.get_scenario(sid)
    if env is None:
        raise not_found("scenario")
    if etag := store.scenario_etag(sid):
        response.headers["ETag"] = etag
    return env


def _validated(raw: dict) -> dict:
    """A v1 file is converted to v2 (SI), then checked against the schema. It is always stored as v2."""
    try:
        file = _ENVELOPE.validate_python(migrate_file(raw))
    except (ValidationError, KeyError, TypeError, ValueError, AttributeError) as e:
        raise HTTPException(422, f"invalid scenario file: {e}") from e
    return file.model_dump(exclude_none=True, by_alias=True)


@router.post("", dependencies=[Depends(require_token)])
def save_scenario(file: dict = Body(...), store: Store = Depends(get_store)) -> dict:
    """Saves a file (demand, supply or projects; v1 or v2) and returns its meta."""
    return store.save_scenario(_validated(file))


@router.put("/{sid}", dependencies=[Depends(require_token)])
def replace_scenario(
    sid: str,
    response: Response,
    file: dict = Body(...),
    if_match: str | None = Header(default=None),
    store: Store = Depends(get_store),
) -> dict:
    """Replaces a stored scenario (saves to the same place). With `If-Match: <etag from GET>`, a scenario that was
    saved over in the meantime is 412 instead of being overwritten."""
    envelope = _validated(file)
    try:
        meta = store.replace_scenario(sid, envelope, if_match)
    except PreconditionFailed as e:
        raise HTTPException(412, "the scenario changed since it was read") from e
    if meta is None:
        raise not_found("scenario")
    if etag := store.scenario_etag(sid):
        response.headers["ETag"] = etag
    return meta


@router.delete("/{sid}", dependencies=[Depends(require_token)])
def delete_scenario(sid: str, store: Store = Depends(get_store)) -> dict:
    """Deletes a saved scenario."""
    if not store.delete_scenario(sid):
        raise not_found("scenario")
    return {"deleted": sid}
