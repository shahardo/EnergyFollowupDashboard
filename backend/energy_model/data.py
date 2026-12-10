"""הנתונים המשותפים עם הדשבורד: הקטלוג, התרחישים המוכנים, תבניות המדיניות וכללי התכנון.

כולם נקראים מאותם קובצי JSON שהדשבורד קורא (src/data). התיקייה נקבעת ב-ENERGY_DATA_DIR, או נמצאת
יחסית לחבילה (backend/energy_model → ../../src/data), גם בתוך תמונת ה-Docker.
"""

from __future__ import annotations

import copy
import json
import os
from functools import lru_cache
from pathlib import Path

from .supply import interpolate_capacity

DEMAND_PRESETS = ("low", "medium", "high")
SUPPLY_PRESETS = ("reference", "declared", "tested")
#: The planning window the rules in planPresets.json were authored for (twin of PLAN_BASE_YEAR / PLAN_HORIZON_YEAR in
#: src/data/scenarioPlan.ts): a supply scenario has no base year or horizon of its own.
PLAN_BASE_YEAR = 2025
PLAN_HORIZON_YEAR = 2050
#: The PV-fields capacity (W) used when the declared template has no `solar` source (the base-year fleet, ~5.7 GW).
FALLBACK_SOLAR_BASE_W = 5.7e9


def data_dir() -> Path:
    """התיקייה של src/data."""
    env = os.environ.get("ENERGY_DATA_DIR")
    if env:
        return Path(env)
    return Path(__file__).resolve().parents[2] / "src" / "data"


def read_json(rel: str) -> dict:
    """קובץ JSON מתוך src/data."""
    return json.loads((data_dir() / rel).read_text(encoding="utf-8"))


@lru_cache
def _catalog() -> dict:
    return read_json("catalog.json")


def catalog() -> dict:
    """The shared catalogue (catalog.json): a copy each call, so a caller may change it without touching the cache."""
    return copy.deepcopy(_catalog())


def demand_preset(level: str) -> dict:
    """תרחיש ביקוש מוכן (data של הקובץ)."""
    return read_json(f"scenarios/demand-{level}.json")["data"]


def supply_preset(level: str, policy: str) -> dict:
    """תרחיש היצע מוכן לתרחיש ביקוש ולמדיניות."""
    return read_json(f"scenarios/supply-{level}-{policy}.json")["data"]


def with_channel_defaults(source: dict) -> dict:
    """A policy-template source with the channel's static fields from the catalogue (the template's own fields win)."""
    defaults = next((c["defaults"] for c in _catalog()["sources"] if c["key"] == source["key"]), {})
    return {**copy.deepcopy(defaults), **source}


def history_until() -> int:
    """The last history year (`energySystem.historyUntil`): the gas filler's build rate applies after it."""
    return int(read_json("energySystem.json").get("historyUntil") or 0)


def policy_template(policy: str) -> dict:
    """A policy template (src/data/policies): only what the policy varies; the rest comes from the catalogue."""
    data = read_json(f"policies/supply-{policy}.json")["data"]
    return {**data, "sources": [with_channel_defaults(s) for s in data["sources"]]}


def plan_presets() -> dict:
    """The plan rules of every policy (a copy each call: see `_plan_presets`)."""
    return copy.deepcopy(_plan_presets())


@lru_cache
def _plan_presets() -> dict:
    """כללי התכנון לכל מדיניות, עם הסולארי של שנת הבסיס מתבנית המדיניות המוצהרת (כמו scenarioPlan.ts)."""
    raw = read_json("planPresets.json")
    solar = next((s for s in policy_template("declared")["sources"] if s["key"] == "solar"), None)
    base = interpolate_capacity(solar["capacity"], PLAN_BASE_YEAR) if solar else FALLBACK_SOLAR_BASE_W
    out = {}
    for p in SUPPLY_PRESETS:
        r = raw[p]
        params = {**{k: v for k, v in r.items() if k != "solar"}}
        # Same key order as in Zod (schema order), so the written file is identical.
        out[p] = {
            "solar": {"base": base, "slope": r["solar"]["slope"]},
            "solarRooftop": params["solarRooftop"],
            "solarAgro": params["solarAgro"],
            "importElectricity": params["importElectricity"],
            "geothermal": params["geothermal"],
            "fusion": params["fusion"],
            "cleanFuels": params["cleanFuels"],
            "hydrogen": params["hydrogen"],
        }
    return out
