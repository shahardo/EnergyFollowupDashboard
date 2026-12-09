"""Calculations of the Python engine: the same results as the dashboard's TypeScript engine (checked against the
goldens)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import Field

from energy_model import schema
from energy_model.autofill import auto_adjust
from energy_model.data import history_until
from energy_model.plan import (
    apply_rules,
    fill_missing_rules,
    measure_non_electric,
    plan_supply,
    project_non_electric,
    upgrade_legacy_plan_params,
)
from energy_model.priority import ideal_supply
from energy_model.supply import compute_demand_series, compute_series

router = APIRouter(prefix="/api", tags=["compute"])


class Pair(schema.Strict):
    demand: schema.DemandScenario
    supply: schema.SupplyScenario


class PriorityOptions(schema.Strict):
    weights: dict[Literal["sustainability", "affordability", "security", "feasibility"], float]
    minFeasibility: float = Field(ge=0, le=1)
    retireBelow: float = Field(ge=0, le=10)
    retireByYear: schema.Year
    #: A cap per channel (W); None = no cap.
    maxPower: dict[str, float | None]
    startYears: dict[str, dict[Literal["earliest", "realistic"], schema.Year]] | None = None


class IdealRequest(Pair):
    #: The trilemma scores per channel (must include "other", for channels that are missing).
    scores: dict[str, schema.TrilemmaScore]
    options: PriorityOptions


def _dicts(p: Pair) -> tuple[dict, dict]:
    # A legacy `planParams` becomes per-source rules; a source with no rule gets the policy rule.
    return schema.dump(p.demand), fill_missing_rules(upgrade_legacy_plan_params(schema.dump(p.supply)))


@router.post("/series")
def series(p: Pair) -> dict:
    """Demand by sector, net demand, supply by source and the gap (computeSeries)."""
    d, s = _dicts(p)
    return compute_series(compute_demand_series(d), s)


@router.post("/plan-supply")
def plan(p: Pair) -> dict:
    """The supply of the plan tab's limited mode (planSupply)."""
    d, s = _dicts(p)
    ds = compute_demand_series(d)
    m = measure_non_electric(d, project_non_electric(d, ds["demandPoints"]), ds["years"])
    fuels = [
        {"year": y, "fuels": m["fuels"][i]["netEnergy"], "gas": m["gas"][i]["netEnergy"]}
        for i, y in enumerate(ds["years"])
    ]
    return plan_supply(s, ds["years"], ds["totals"], fuels)


@router.post("/auto-adjust")
def adjust(p: Pair) -> dict:
    """Auto-adjust of the supply to the net demand (autoAdjust)."""
    d, s = _dicts(p)
    return auto_adjust(compute_demand_series(d)["totals"], s)


@router.post("/apply-plan-rules")
def rules(p: Pair) -> dict:
    """Every build-out rule, and the gas fill (applyPlanRules)."""
    d, s = _dicts(p)
    return apply_rules(s, compute_demand_series(d)["totals"], history_until())


@router.post("/ideal-supply")
def ideal(r: IdealRequest) -> dict:
    """The ideal curve of the priority tab (idealSupply)."""
    d, s = _dicts(r)
    scores = {k: v.model_dump() for k, v in r.scores.items()}
    scores.setdefault("other", {"security": 5, "affordability": 5, "sustainability": 5, "feasibility": 0.5})
    return ideal_supply(compute_demand_series(d)["totals"], s, scores, r.options.model_dump(exclude_none=True))
