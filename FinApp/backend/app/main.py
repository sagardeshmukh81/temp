"""FastAPI application: REST API under /api plus the built React app (single process).

Run (dev):   uvicorn app.main:app --reload --port 8000        (from backend/)
Run (prod):  uvicorn app.main:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import base64
import binascii
import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError
from starlette.middleware.base import BaseHTTPMiddleware

from . import __version__
from .config import Settings, load_settings
from .database import get_database, init_database
from .errors import DomainError
from .routers import api_router
from .seed import seed_defaults, seed_demo

log = logging.getLogger("finapp")


class BasicAuthMiddleware(BaseHTTPMiddleware):
    """Optional single-user HTTP Basic auth (enable with FINAPP_USERNAME / FINAPP_PASSWORD)."""

    def __init__(self, app, username: str, password: str):
        super().__init__(app)
        self.username, self.password = username, password

    async def dispatch(self, request: Request, call_next):
        if request.url.path == "/api/health":
            return await call_next(request)
        header = request.headers.get("authorization", "")
        if header.lower().startswith("basic "):
            try:
                user, _, pwd = base64.b64decode(header[6:]).decode("utf-8").partition(":")
            except (binascii.Error, UnicodeDecodeError):
                user, pwd = "", ""
            if secrets.compare_digest(user, self.username) and secrets.compare_digest(pwd, self.password):
                return await call_next(request)
        return JSONResponse({"detail": "Authentication required"}, status_code=401,
                            headers={"WWW-Authenticate": 'Basic realm="FinApp"'})


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        db = init_database(settings.database_url)
        with db.session() as s:
            seed_defaults(s)
            if settings.seed_demo and seed_demo(s):
                log.info("Demo data loaded")
        log.info("FinApp %s using database %s", __version__, settings.db_path)
        yield
        get_database().engine.dispose()

    app = FastAPI(title="FinApp - Personal Finance & Retirement Planning", version=__version__, lifespan=lifespan)

    if settings.auth_enabled:
        app.add_middleware(BasicAuthMiddleware, username=settings.username, password=settings.password)

    @app.exception_handler(DomainError)
    async def _domain_error(_request: Request, exc: DomainError):
        return JSONResponse({"detail": exc.message}, status_code=exc.status_code)

    @app.exception_handler(IntegrityError)
    async def _integrity_error(_request: Request, exc: IntegrityError):
        return JSONResponse({"detail": "The change conflicts with existing records"}, status_code=409)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_request: Request, exc: RequestValidationError):
        msgs = []
        for e in exc.errors():
            field = ".".join(str(p) for p in e.get("loc", []) if p not in ("body", "query", "path"))
            msgs.append(f"{field}: {e.get('msg')}" if field else str(e.get("msg")))
        return JSONResponse({"detail": "; ".join(msgs), "errors": jsonable_encoder(exc.errors())}, status_code=422)

    app.include_router(api_router)

    dist = settings.frontend_dist
    if (dist / "index.html").exists():
        # Vite emits hashed bundles to dist/static (see frontend/vite.config.ts); /assets/* are app pages.
        if (dist / "static").is_dir():
            app.mount("/static", StaticFiles(directory=dist / "static"), name="static")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa(full_path: str):
            if full_path.startswith("api/"):
                return JSONResponse({"detail": "Not found"}, status_code=404)
            candidate = (dist / full_path).resolve()
            if full_path and candidate.is_file() and dist in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(dist / "index.html")
    else:
        @app.get("/", include_in_schema=False)
        async def no_frontend():
            return JSONResponse({"detail": "API is running. Build the frontend (frontend/dist) or use the Vite dev server on :5173.",
                                 "docs": "/docs"})

    return app


app = create_app()
