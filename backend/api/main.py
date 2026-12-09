"""השרת: FastAPI עם ה-API ב-/api, והאתר הבנוי (dist) ב-/ כשהוא קיים.

הרצה מקומית: uvicorn api.main:app --reload (מתוך backend/), או npm run api.
בקונטיינר (Dockerfile, Google Cloud Run): אותה אפליקציה על הפורט שב-$PORT (ברירת מחדל 7860).
"""

from __future__ import annotations

import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.responses import JSONResponse

from .deps import Settings, check_settings, is_hosted
from .routes import compute, osemosys, scenarios
from .runner import Runner
from .store import GcsClient, HubSync, Store

log = logging.getLogger("energy")
VERSION = "0.1.0"


class BodyLimit:
    """ASGI middleware: a request whose Content-Length is above `max_bytes` gets 413 before its body is read.
    (A chunked upload has no Content-Length and is not covered.)"""

    def __init__(self, app, max_bytes: int):
        self.app, self.max_bytes = app, max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            for key, value in scope["headers"]:
                if key == b"content-length":
                    try:
                        too_big = int(value) > self.max_bytes
                    except ValueError:
                        too_big = False
                    if too_big:
                        response = JSONResponse({"detail": "request body too large"}, status_code=413)
                        await response(scope, receive, send)
                        return
        await self.app(scope, receive, send)


def create_app(settings: Settings | None = None, hub_client=None) -> FastAPI:
    """בונה את האפליקציה. hub_client: תחליף ל-GCS בבדיקות."""
    settings = settings or Settings.from_env()
    check_settings(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        sync = None
        restore = "off"
        if settings.state_bucket:
            client = hub_client or GcsClient()
            sync = HubSync(client, settings.state_bucket, settings.state_dir, settings.sync_every)
            settings.state_dir.mkdir(parents=True, exist_ok=True)
            try:
                sync.restore()
                restore = "ok"
            except Exception:  # noqa: BLE001 - start empty rather than not at all
                log.exception("could not restore state from %s", settings.state_bucket)
                restore = "failed"  # shown in /api/health: the saved runs and scenarios are not there
        store = Store(settings.state_dir, sync)
        try:
            interrupted = store.fail_interrupted()
            if interrupted:
                log.warning("%d runs were interrupted by a restart", interrupted)
        except Exception:  # noqa: BLE001 - a bad state file must not crash-loop the service
            log.exception("could not mark interrupted runs as failed")
        runner = Runner(
            store,
            settings.max_active_runs,
            settings.run_time_limit,
            on_finish=(lambda _rid: sync.flush("run finished")) if sync else None,
            max_queued=settings.max_queued_runs,
            keep=settings.run_keep,
        )
        app.state.settings, app.state.store, app.state.runner, app.state.sync = settings, store, runner, sync
        app.state.restore = restore
        if sync:
            sync.start()
        runner.start()
        yield
        runner.stop()
        if sync:
            sync.stop()

    # The interactive docs and the schema are for development; a hosted server does not publish them.
    docs = {"docs_url": None, "redoc_url": None, "openapi_url": None} if is_hosted(settings) else {}
    app = FastAPI(title="Energy dashboard API", version=VERSION, lifespan=lifespan, **docs)
    app.state.settings = settings
    app.state.waiters = threading.BoundedSemaphore(settings.max_waiting_requests)
    app.add_middleware(BodyLimit, max_bytes=settings.max_body_bytes)  # added first, so CORS wraps its 413
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["ETag"],
    )

    @app.exception_handler(RequestValidationError)
    async def _invalid(_request, exc: RequestValidationError) -> JSONResponse:
        """The usual 422 body without the echoed `input`: a NaN there made FastAPI's own encoder fail (a 500), and a
        large body should not be sent back."""
        detail = [{"type": e["type"], "loc": list(e["loc"]), "msg": e["msg"]} for e in exc.errors()]
        return JSONResponse({"detail": detail}, status_code=422)

    @app.exception_handler(OverflowError)
    @app.exception_handler(ZeroDivisionError)
    async def _arithmetic(_request, exc: ArithmeticError) -> JSONResponse:
        """A request whose numbers blow up the calculation (a huge growth rate, say) is a bad request, not a 500."""
        return JSONResponse(
            {"detail": f"the numbers in the request overflow the calculation ({type(exc).__name__})"}, 422
        )

    @app.get("/api/health", tags=["meta"])
    def health() -> dict:
        """השרת חי; גרסה, המודל, והאם יש מראה ואם נדרש טוקן."""
        return {
            "status": "ok",
            "version": VERSION,
            "osemosys": {"model": "generated from the dashboard data", "solver": "highs"},
            "stateMirror": bool(app.state.sync) if hasattr(app.state, "sync") else False,
            #: "off" (no mirror), "ok", or "failed": the mirror is configured but its restore failed at start.
            "stateRestore": getattr(app.state, "restore", "off"),
            "tokenRequired": bool(settings.run_token),
            "maxActiveRuns": settings.max_active_runs,
        }

    app.include_router(compute.router)
    app.include_router(scenarios.router)
    app.include_router(osemosys.router)

    # האתר הבנוי: הקבצים ב-/assets, וכל השאר מחזיר את index.html (HashRouter, אז זה רק לשורש).
    dist = settings.dist_dir
    if (dist / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/", include_in_schema=False)
        def index() -> FileResponse:
            return FileResponse(dist / "index.html")

    return app


app = create_app()
