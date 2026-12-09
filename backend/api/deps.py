"""הגדרות השרת (ממשתני סביבה) והתלויות המשותפות לנתיבים: החנות, המריץ והרשאת הכתיבה."""

from __future__ import annotations

import hmac
import os
from dataclasses import dataclass, field
from pathlib import Path

from fastapi import Header, HTTPException, Request

ROOT = Path(__file__).resolve().parents[2]


def _env(name: str, cast, default):
    """An environment variable as `cast` (int / float), or `default` when unset; a malformed value stops the server at
    start with a message that names the variable (not a bare `ValueError: invalid literal`)."""
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    try:
        return cast(raw)
    except ValueError:
        raise RuntimeError(f"{name} must be a {cast.__name__} (got {raw!r})") from None


def is_hosted(settings: Settings | None = None) -> bool:
    """Running on Cloud Run (`K_SERVICE`) or with `RUN_IN_REQUEST`: the server is reachable by others."""
    return bool(os.environ.get("K_SERVICE")) or bool(settings and settings.run_in_request)


@dataclass
class Settings:
    """משתני הסביבה של השרת."""

    #: תיקיית המצב (תרחישים והרצות).
    state_dir: Path = field(
        default_factory=lambda: Path(os.environ.get("STATE_DIR", ROOT / "backend" / "var" / "state"))
    )
    #: bucket ב-Google Cloud Storage שמשמש מראה למצב; בלי STATE_BUCKET אין מראה (ההרשאה דרך חשבון השירות של השירות).
    state_bucket: str | None = field(default_factory=lambda: os.environ.get("STATE_BUCKET") or None)
    #: כל כמה שניות המראה נדחפת כשיש שינוי.
    sync_every: float = field(default_factory=lambda: _env("SYNC_EVERY", float, 300.0))
    #: מספר הרצות OSeMOSYS במקביל.
    max_active_runs: int = field(default_factory=lambda: _env("MAX_ACTIVE_RUNS", int, 1))
    #: הגבלת הזמן של פתרון (שניות).
    run_time_limit: float = field(default_factory=lambda: _env("RUN_TIME_LIMIT", float, 1800.0))
    #: How many runs may wait in the queue; one more is refused with 429.
    max_queued_runs: int = field(default_factory=lambda: _env("MAX_QUEUED_RUNS", int, 20))
    #: How many finished runs are kept; older ones are deleted (named runs younger than 30 days survive).
    run_keep: int = field(default_factory=lambda: _env("RUN_KEEP", int, 200))
    #: With `RUN_IN_REQUEST`: how many submit requests may wait for their run at once (each holds a pool thread).
    max_waiting_requests: int = field(default_factory=lambda: _env("MAX_WAITING_REQUESTS", int, 8))
    #: The largest request body (by Content-Length) the server reads; bigger ones get 413.
    max_body_bytes: int = field(default_factory=lambda: _env("MAX_BODY_BYTES", int, 5 * 1024 * 1024))
    #: בקשת ההרצה מחכה עד שההרצה מסתיימת (Cloud Run: בלי בקשה פתוחה ה-CPU מואט, וההרצה ברקע הייתה נתקעת).
    run_in_request: bool = field(
        default_factory=lambda: os.environ.get("RUN_IN_REQUEST", "").lower() in ("1", "true", "yes")
    )
    #: אם מוגדר: הרצה, שמירה ומחיקה בשרת דורשות את הטוקן הזה בכותרת X-Run-Token.
    run_token: str | None = field(default_factory=lambda: (os.environ.get("RUN_TOKEN") or "").strip() or None)
    #: תיקיית האתר הבנוי (dist); אם קיימת, מוגשת ב-/.
    dist_dir: Path = field(default_factory=lambda: Path(os.environ.get("DIST_DIR", ROOT / "dist")))
    #: מקורות נוספים שמותר להם לקרוא ל-API מהדפדפן (מופרדים בפסיקים).
    cors_origins: list[str] = field(
        default_factory=lambda: [
            o.strip()
            for o in os.environ.get("CORS_ORIGINS", "http://localhost:5173,https://shahardo.github.io").split(",")
            if o.strip()
        ]
    )

    @classmethod
    def from_env(cls) -> Settings:
        """The settings from the environment, checked: a bad value raises `RuntimeError` naming it."""
        settings = cls()
        check_settings(settings)
        return settings


def check_settings(settings: Settings) -> None:
    """Fail closed: on Cloud Run (`K_SERVICE`) or with `RUN_IN_REQUEST`, an empty or blank `RUN_TOKEN` is an error,
    so a missing secret can never leave every write route open. Local development (neither set) needs no token."""
    for name, value, low, high in (
        ("SYNC_EVERY", settings.sync_every, 1, 86_400),
        ("MAX_ACTIVE_RUNS", settings.max_active_runs, 1, 16),
        ("RUN_TIME_LIMIT", settings.run_time_limit, 1, 86_400),
        ("MAX_WAITING_REQUESTS", settings.max_waiting_requests, 1, 30),
        ("MAX_QUEUED_RUNS", settings.max_queued_runs, 1, 1000),
        ("RUN_KEEP", settings.run_keep, 1, 100_000),
        ("MAX_BODY_BYTES", settings.max_body_bytes, 1024, 1024**3),
    ):
        if not low <= value <= high:
            raise RuntimeError(f"{name} must be between {low} and {high} (got {value})")
    if is_hosted(settings) and not (settings.run_token or "").strip():
        raise RuntimeError("RUN_TOKEN must be set (and not blank) when running on Cloud Run or with RUN_IN_REQUEST")


def require_token(request: Request, x_run_token: str | None = Header(default=None)) -> None:
    """הרשאת כתיבה: כשמוגדר RUN_TOKEN, הכותרת X-Run-Token חייבת להתאים לו."""
    expected = request.app.state.settings.run_token
    # Compare bytes: hmac.compare_digest raises TypeError for a non-ASCII str, which would be a 500 instead of a 401.
    if expected and not (x_run_token and hmac.compare_digest(x_run_token.encode(), expected.encode())):
        raise HTTPException(status_code=401, detail="run token required")
