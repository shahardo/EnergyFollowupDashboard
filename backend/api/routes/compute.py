"""חישובים של מנוע ה-Python: אותן תוצאות כמו מנוע ה-TypeScript של הדשבורד (נבדק מול קובצי הייחוס)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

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


class Pair(BaseModel):
    demand: schema.DemandScenario
    supply: schema.SupplyScenario


class PriorityOptions(BaseModel):
    weights: dict[Literal["sustainability", "affordability", "security", "feasibility"], float]
    minFeasibility: float = Field(ge=0, le=1)
    retireBelow: float = Field(ge=0, le=10)
    retireByYear: schema.Year
    #: תקרה לכל ערוץ (W); None = בלי תקרה.
    maxPower: dict[str, float | None]
    startYears: dict[str, dict[Literal["earliest", "realistic"], schema.Year]] | None = None


class IdealRequest(Pair):
    #: ציוני הטרילמה לכל ערוץ (חייב לכלול "other", לערוצים שחסרים).
    scores: dict[str, schema.TrilemmaScore]
    options: PriorityOptions


def _dicts(p: Pair) -> tuple[dict, dict]:
    # A legacy `planParams` becomes per-source rules; a source with no rule gets the policy rule.
    return schema.dump(p.demand), fill_missing_rules(upgrade_legacy_plan_params(schema.dump(p.supply)))


@router.post("/series")
def series(p: Pair) -> dict:
    """ביקוש לפי מגזר, ביקוש נטו, היצע לפי מקור והפער (computeSeries)."""
    d, s = _dicts(p)
    return compute_series(compute_demand_series(d), s)


@router.post("/plan-supply")
def plan(p: Pair) -> dict:
    """האספקה של טאב תכנון התרחישים (planSupply)."""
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
    """התאמה אוטומטית של ההיצע לביקוש נטו (autoAdjust)."""
    d, s = _dicts(p)
    return auto_adjust(compute_demand_series(d)["totals"], s)


@router.post("/apply-plan-rules")
def rules(p: Pair) -> dict:
    """כל כללי התכנון ומילוי בגז (applyPlanRules)."""
    d, s = _dicts(p)
    return apply_rules(s, compute_demand_series(d)["totals"], history_until())


@router.post("/ideal-supply")
def ideal(r: IdealRequest) -> dict:
    """העקומה האידאלית של טאב התעדוף (idealSupply)."""
    d, s = _dicts(r)
    scores = {k: v.model_dump() for k, v in r.scores.items()}
    scores.setdefault("other", {"security": 5, "affordability": 5, "sustainability": 5, "feasibility": 0.5})
    return ideal_supply(compute_demand_series(d)["totals"], s, scores, r.options.model_dump(exclude_none=True))
