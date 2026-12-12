from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import logging
from pathlib import Path

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.api.routes.attachments import router as attachments_router
from app.api.routes.auth import router as auth_router
from app.api.routes.contacts import router as contacts_router
from app.api.routes.conversations import router as conversations_router
from app.api.routes.health import router as health_router
from app.api.routes.messages import router as messages_router
from app.api.routes.users import router as users_router
from app.core.config import get_settings
from app.db.seed import seed_database
from app.db.session import SessionLocal
from app.ws.handler import router as ws_router

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Ensure local storage directories exist and optionally seed demo data."""
    settings_factory = getattr(app.state, "settings_factory", get_settings)
    settings = settings_factory()
    Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    if settings.SEED_DEMO_DATA:
        session_factory = getattr(app.state, "session_factory", SessionLocal)
        db = session_factory()
        try:
            counts = seed_database(db, settings)
            logger.info(
                "Startup demo seed complete: users=%d contacts=%d conversations=%d messages=%d",
                counts["users"],
                counts["contacts"],
                counts["conversations"],
                counts["messages"],
            )
        except Exception as exc:
            db.rollback()
            logger.error(
                "Startup demo seed failed (%s). Ensure database migrations are applied.",
                type(exc).__name__,
            )
            raise RuntimeError(
                "Demo database seeding failed during startup."
            ) from None
        finally:
            db.close()
    yield


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()

    app = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        debug=settings.DEBUG,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(SQLAlchemyError)
    async def sqlalchemy_exception_handler(
        _request: Request, _exc: SQLAlchemyError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "An internal database error occurred."},
        )

    app.include_router(health_router)
    app.include_router(ws_router)
    app.include_router(auth_router, prefix=settings.API_V1_PREFIX)
    app.include_router(users_router, prefix=settings.API_V1_PREFIX)
    app.include_router(contacts_router, prefix=settings.API_V1_PREFIX)
    app.include_router(conversations_router, prefix=settings.API_V1_PREFIX)
    app.include_router(messages_router, prefix=settings.API_V1_PREFIX)
    app.include_router(attachments_router, prefix=settings.API_V1_PREFIX)
    return app


app = create_app()
