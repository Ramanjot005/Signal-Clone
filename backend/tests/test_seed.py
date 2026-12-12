from collections.abc import Generator
import logging
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import hash_password
from app.db.seed import DEMO_PASSWORD, DEMO_USERS, seed_database
from app.db.session import get_db
from app.main import create_app
from app.models import Contact, Conversation, Message, User


def test_seed_database_is_idempotent_and_demo_users_can_login(
    client: TestClient, db_session: Session, test_settings: Settings
) -> None:
    first_counts = seed_database(db_session, test_settings)
    second_counts = seed_database(db_session, test_settings)

    assert first_counts == second_counts
    assert first_counts["users"] == 5
    assert first_counts["contacts"] == 10
    assert first_counts["conversations"] == 4
    assert first_counts["messages"] == 7

    users = db_session.query(User).all()
    assert all(
        u.avatar_url and u.avatar_url.startswith("/api/v1/auth/avatars/") for u in users
    )

    for spec in DEMO_USERS:
        login_res = client.post(
            "/api/v1/auth/login",
            json={"identifier": spec["username"], "password": DEMO_PASSWORD},
        )
        assert login_res.status_code == 200
        assert login_res.json()["user"]["username"] == spec["username"]
        assert login_res.json()["user"]["is_verified"] is True

        me_res = client.get("/api/v1/auth/me")
        assert me_res.status_code == 200
        assert me_res.json()["username"] == spec["username"]

    phone_login_res = client.post(
        "/api/v1/auth/login",
        json={"identifier": "+15550102", "password": DEMO_PASSWORD},
    )
    assert phone_login_res.status_code == 200
    assert phone_login_res.json()["user"]["username"] == "bob"


def test_seed_preserves_existing_users_passwords_and_avoids_phone_conflicts(
    client: TestClient, db_session: Session, test_settings: Settings
) -> None:
    existing_alice = User(
        username="alice",
        phone_number="+15559999",
        password_hash=hash_password("ExistingCustomPass999!"),
        display_name="Original Alice",
        about="Existing account",
        is_verified=True,
    )
    existing_phone_holder = User(
        username="real_user",
        phone_number="+15550102",
        password_hash=hash_password("RealUserPass999!"),
        display_name="Real User",
        is_verified=True,
    )
    db_session.add_all([existing_alice, existing_phone_holder])
    db_session.commit()

    first_counts = seed_database(db_session, test_settings)
    second_counts = seed_database(db_session, test_settings)
    assert first_counts == second_counts
    assert first_counts["users"] == 6

    db_session.expire_all()
    refreshed_alice = db_session.scalar(select(User).where(User.username == "alice"))
    assert refreshed_alice is not None
    assert refreshed_alice.display_name == "Original Alice"
    assert refreshed_alice.phone_number == "+15559999"

    # Existing Alice password must NOT be overwritten
    alice_demo_fail = client.post(
        "/api/v1/auth/login",
        json={"identifier": "alice", "password": DEMO_PASSWORD},
    )
    assert alice_demo_fail.status_code == 401

    alice_custom_ok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "alice", "password": "ExistingCustomPass999!"},
    )
    assert alice_custom_ok.status_code == 200

    # Bob was still created cleanly without colliding on +15550102
    bob_ok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "bob", "password": DEMO_PASSWORD},
    )
    assert bob_ok.status_code == 200
    assert bob_ok.json()["user"]["phone_number"] is None

    for username in ("charlie", "diana", "evan"):
        res = client.post(
            "/api/v1/auth/login",
            json={"identifier": username, "password": DEMO_PASSWORD},
        )
        assert res.status_code == 200

    assert db_session.query(Contact).count() == 10
    assert db_session.query(Conversation).count() == 4
    assert db_session.query(Message).count() == 7


def test_production_startup_seeding_is_idempotent_and_never_logs_secrets(
    db_engine_and_factory, tmp_path: Path, caplog
) -> None:
    _engine, TestingSessionLocal = db_engine_and_factory
    upload_dir = tmp_path / "prod_uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    jwt_secret = "super-secret-production-jwt-key-at-least-32-chars"

    prod_settings = Settings(
        APP_ENV="production",
        DEBUG=False,
        JWT_SECRET_KEY=jwt_secret,
        AUTH_COOKIE_SECURE=True,
        AUTH_COOKIE_SAMESITE="none",
        UPLOAD_DIR=str(upload_dir),
        DATABASE_URL=f"sqlite:///{(tmp_path / 'test_signal.db').as_posix()}",
        SEED_DEMO_DATA=True,
    )

    def build_client() -> TestClient:
        app = create_app()
        app.state.session_factory = TestingSessionLocal
        app.state.settings_factory = lambda: prod_settings

        def override_get_db() -> Generator[Session, None, None]:
            session = TestingSessionLocal()
            try:
                yield session
            finally:
                session.close()

        app.dependency_overrides[get_db] = override_get_db
        app.dependency_overrides[get_settings] = lambda: prod_settings
        return TestClient(app)

    with caplog.at_level(logging.INFO):
        with build_client() as client_first:
            health_res = client_first.get("/health")
            assert health_res.status_code == 200
            assert health_res.json() == {
                "status": "ok",
                "database": "connected",
                "environment": "production",
            }

        with build_client() as client_second:
            for spec in DEMO_USERS:
                login_res = client_second.post(
                    "/api/v1/auth/login",
                    json={"identifier": spec["username"], "password": DEMO_PASSWORD},
                )
                assert login_res.status_code == 200
                assert login_res.json()["user"]["username"] == spec["username"]

    with TestingSessionLocal() as session:
        assert session.query(User).count() == 5
        assert session.query(Contact).count() == 10
        assert session.query(Conversation).count() == 4
        assert session.query(Message).count() == 7

    assert jwt_secret not in caplog.text
    assert DEMO_PASSWORD not in caplog.text
