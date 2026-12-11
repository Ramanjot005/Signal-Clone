from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.db.base import Base
from app.db.session import create_db_engine, get_db
from app.main import create_app
import app.models  # noqa: F401


@pytest.fixture()
def test_settings(tmp_path: Path) -> Settings:
    """Provide isolated test settings using temporary storage."""
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        APP_ENV="test",
        JWT_SECRET_KEY="test-only-secret-key-at-least-32-bytes-long",
        UPLOAD_DIR=str(upload_dir),
        DATABASE_URL=f"sqlite:///{(tmp_path / 'test_signal.db').as_posix()}",
    )


@pytest.fixture()
def db_engine_and_factory(tmp_path: Path):
    """Provide an isolated SQLite engine and sessionmaker per test."""
    db_file = tmp_path / "test_signal.db"
    engine = create_db_engine(f"sqlite:///{db_file.as_posix()}")
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
    )
    try:
        yield engine, TestingSessionLocal
    finally:
        engine.dispose()


@pytest.fixture()
def db_session(db_engine_and_factory) -> Generator[Session, None, None]:
    """Provide an isolated SQLite database session per test."""
    _engine, TestingSessionLocal = db_engine_and_factory
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client(
    db_engine_and_factory, db_session: Session, test_settings: Settings
) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to the isolated test DB and settings."""
    _engine, TestingSessionLocal = db_engine_and_factory
    app = create_app()
    app.state.session_factory = TestingSessionLocal
    app.state.settings_factory = lambda: test_settings

    def override_get_db() -> Generator[Session, None, None]:
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    def override_get_settings() -> Settings:
        return test_settings

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = override_get_settings
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
