"""עזרים בסיסיים: שנים, עיגול וחסימה (פורט של src/model/years.ts ו-src/model/math.ts).

כל הפונקציות שומרות על ההתנהגות של גרסת ה-TypeScript, כולל העיגול של JavaScript (Math.round מעגל
חצי כלפי מעלה, ולא "עיגול בנקאי" כמו round של Python).
"""

from __future__ import annotations

import math

from .units import SECONDS_PER_YEAR, W_PER_GW, W_PER_MW  # noqa: F401  (re-exported)

#: צעד העיגול של הספק: 0.01 GW (‎1e7 W).
POWER_STEP = 0.01 * W_PER_GW

INF = math.inf


def year_range(start: int, end: int) -> list[int]:
    """כל השנים מ-start עד end, כולל שתיהן."""
    return list(range(int(start), int(end) + 1))


def clamp(v: float, lo: float, hi: float) -> float:
    """v בתוך הטווח lo..hi."""
    return min(hi, max(lo, v))


def linear_share(x: float, a: float, b: float) -> float:
    """המיקום היחסי (0..1) של x בין a ל-b, חסום. בטווח מנוון (b ≤ a): 1 מ-b והלאה, 0 לפניו."""
    if b <= a:
        return 1.0 if x >= b else 0.0
    return clamp((x - a) / (b - a), 0.0, 1.0)


def lerp_series(points: list[dict], year: float, key: str, before: str = "flat") -> float:
    """Linear interpolation of points sorted by year, at `year` (twin of `lerpSeries`).

    Exact at a point (at a repeated year the first point of that year, and a step after it); flat after the last
    point; before the first point it is flat (`before="flat"`) or 0 (`"zero"`); no points: 0.
    """
    n = len(points)
    if n == 0:
        return 0.0
    if year < points[0]["year"] and before == "zero":
        return 0.0
    if year <= points[0]["year"]:
        return points[0][key]
    if year >= points[-1]["year"]:
        return points[-1][key]
    for i in range(1, n):
        a, b = points[i - 1], points[i]
        if year > b["year"]:
            continue
        if year == b["year"] or b["year"] == a["year"]:
            return b[key]
        return a[key] + ((b[key] - a[key]) * (year - a["year"])) / (b["year"] - a["year"])
    return points[-1][key]


def js_round(v: float) -> float:
    """Math.round של JavaScript: חצי מעוגל כלפי מעלה (לכיוון +∞)."""
    return math.floor(v + 0.5)


def round_up_power(w: float) -> float:
    """עיגול הספק (W) כלפי מעלה לצעד של 0.01 GW, עם סובלנות של 1e-6 (כמו roundUpPower)."""
    return math.ceil(w / POWER_STEP - 1e-6) * POWER_STEP


def round_power(w: float) -> float:
    """עיגול רגיל של הספק (W) לצעד של 0.01 GW (כמו roundPower)."""
    return js_round(w / POWER_STEP) * POWER_STEP


def round2(v: float) -> float:
    """עיגול רגיל ל-0.01 (כמו round2)."""
    return js_round(v * 100) / 100


#: Below this power (W) the editing helpers round to 1 MW instead of 0.01 GW (twin of `SMALL_POWER`).
SMALL_POWER = 10 * POWER_STEP


def round_edited_power(w: float) -> float:
    """Rounding of a power (W) the user edits: 0.01 GW, but 1 MW under 0.1 GW (twin of `roundEditedPower`)."""
    step = W_PER_MW if abs(w) < SMALL_POWER else POWER_STEP
    return js_round(w / step) * step
