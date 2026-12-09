import logging
from contextlib import asynccontextmanager

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from fastapi import FastAPI, Request
from fastapi.routing import APIRoute
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import DuplicateKeyError
from starlette.middleware.sessions import SessionMiddleware

from . import db
from .config import get_settings
from .errors import ServiceError
from .routers import auth, categories, claims, health, items, matches, profile, stats, users
from .services import item_service, rate_limit

log = logging.getLogger("refind")


async def archive_stale_job() -> None:
    """Daily job (§4.5). Errors are logged, never raised: the next run tries again."""
    try:
        count = await item_service.archive_stale()
        log.info("archive_stale: archived %d item(s)", count)
    except Exception:
        log.exception("archive_stale failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    await db.connect(settings.app_uri, settings.mongo_db)
    scheduler = None
    if settings.enable_scheduler:
        # 03:00 server time, once a day, never two runs at once. Jobs are kept
        # in memory, so a night the API was down is simply caught up by the
        # next run (archive_stale takes everything older than 60 days).
        scheduler = AsyncIOScheduler()
        scheduler.add_job(archive_stale_job, CronTrigger(hour=3, minute=0), id="archive_stale",
                          max_instances=1, coalesce=True, misfire_grace_time=3600, replace_existing=True)
        scheduler.start()
    yield
    if scheduler is not None:
        scheduler.shutdown(wait=False)
    rate_limit.close()
    await db.disconnect()


def operation_id(route: APIRoute) -> str:
    # The route function's name becomes the OpenAPI operationId, so Orval
    # generates hooks like useListCategories. Keep function names unique.
    return route.name


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="ReFind API",
        description="Smart Lost & Found platform with automatic matching and claim verification.",
        version="0.1.0",
        lifespan=lifespan,
        generate_unique_id_function=operation_id,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Only holds the OAuth state/nonce between /google/login and the callback.
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.jwt_secret,
        session_cookie="refind_oauth",
        max_age=600,
        same_site="lax",
    )

    @app.exception_handler(ServiceError)
    async def service_error(_: Request, exc: ServiceError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

    @app.exception_handler(DuplicateKeyError)
    async def duplicate_key(_: Request, exc: DuplicateKeyError) -> JSONResponse:
        # Never a 500 for a unique-index violation (§5.4).
        return JSONResponse(status_code=409, content={"detail": "Duplicate value"})

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(categories.router)
    app.include_router(items.router)
    app.include_router(items.photos_router)
    app.include_router(matches.router)
    app.include_router(matches.notifications_router)
    app.include_router(claims.router)
    app.include_router(claims.questions_router)
    app.include_router(profile.router)  # /api/users/me before the admin /api/users routes
    app.include_router(users.router)
    app.include_router(stats.router)
    return app


app = create_app()
