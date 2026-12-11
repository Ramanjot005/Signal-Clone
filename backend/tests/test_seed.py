from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.seed import DEMO_PASSWORD, seed_database
from app.models.user import User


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
    assert all(u.avatar_url and u.avatar_url.startswith("/api/v1/auth/avatars/") for u in users)

    for identifier in ("alice", "+15550102", "evan"):
        login_res = client.post(
            "/api/v1/auth/login",
            json={"identifier": identifier, "password": DEMO_PASSWORD},
        )
        assert login_res.status_code == 200
        assert login_res.json()["user"]["is_verified"] is True
