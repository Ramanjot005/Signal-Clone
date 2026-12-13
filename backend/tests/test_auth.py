from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.base import utc_now
from app.models.user import OtpChallenge
from app.services.auth_service import consume_ws_ticket


def _verify_and_get_token(client: TestClient, identifier: str) -> str:
    otp_res = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": identifier, "purpose": "register"},
    )
    assert otp_res.status_code == 201
    otp_data = otp_res.json()
    assert otp_data["mock_otp"] is not None

    verify_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"challenge_id": otp_data["challenge_id"], "code": otp_data["mock_otp"]},
    )
    assert verify_res.status_code == 200
    return verify_res.json()["verification_token"]


def test_register_login_cookie_session_and_logout(client: TestClient) -> None:
    verification_token = _verify_and_get_token(client, "alice_dev")

    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "username": "alice_dev",
            "phone_number": "+15559901",
            "password": "StrongPassword123!",
            "display_name": "Alice Dev",
            "about": "Encrypted thoughts",
            "verification_token": verification_token,
        },
    )
    assert reg_res.status_code == 201
    reg_body = reg_res.json()
    assert reg_body["user"]["username"] == "alice_dev"
    assert reg_body["user"]["is_verified"] is True
    assert "signal_session" in client.cookies

    # Session persists via HttpOnly cookie without explicit Authorization header
    me_res = client.get("/api/v1/auth/me")
    assert me_res.status_code == 200
    assert me_res.json()["display_name"] == "Alice Dev"
    pre_logout_token = reg_body["access_token"]

    # Logout clears cookie, invalidates JWT server-side, and marks user offline
    logout_res = client.post("/api/v1/auth/logout")
    assert logout_res.status_code == 200
    set_cookie_header = logout_res.headers.get("set-cookie", "").lower()
    assert "httponly" in set_cookie_header
    assert "samesite=lax" in set_cookie_header

    unauth_res = client.get("/api/v1/auth/me")
    assert unauth_res.status_code == 401

    # Even explicit Bearer token issued prior to logout must be rejected
    stale_bearer = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {pre_logout_token}"},
    )
    assert stale_bearer.status_code == 401

    # Login by phone number and verify Bearer token works
    login_res = client.post(
        "/api/v1/auth/login",
        json={"identifier": "+15559901", "password": "StrongPassword123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]

    client.cookies.clear()
    bearer_me = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert bearer_me.status_code == 200
    assert bearer_me.json()["phone_number"] == "+15559901"


def test_otp_expiration_and_max_attempts(
    client: TestClient, db_session: Session
) -> None:
    otp_res = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": "bob_test"},
    )
    assert otp_res.status_code == 201
    challenge_id = otp_res.json()["challenge_id"]
    real_code = otp_res.json()["mock_otp"]
    wrong_code = "000000" if real_code != "000000" else "999999"

    # Exhaust max attempts (5)
    for idx in range(5):
        res = client.post(
            "/api/v1/auth/otp/verify",
            json={"challenge_id": challenge_id, "code": wrong_code},
        )
        if idx < 4:
            assert res.status_code == 400
        else:
            assert res.status_code == 429

    # Even the real code should now be rejected
    locked_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"challenge_id": challenge_id, "code": real_code},
    )
    assert locked_res.status_code == 429

    # Expired challenge check
    otp_res2 = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": "bob_expired"},
    )
    c2_id = otp_res2.json()["challenge_id"]
    c2_code = otp_res2.json()["mock_otp"]
    challenge = db_session.get(OtpChallenge, c2_id)
    assert challenge is not None
    challenge.expires_at = utc_now() - timedelta(seconds=10)
    db_session.commit()

    exp_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"challenge_id": c2_id, "code": c2_code},
    )
    assert exp_res.status_code == 400
    assert "expired" in exp_res.json()["detail"].lower()


def test_register_rejects_mismatched_identifier_and_duplicates(
    client: TestClient,
) -> None:
    token_for_alice = _verify_and_get_token(client, "+919876500111")

    # Mismatched identifier
    mismatch_res = client.post(
        "/api/v1/auth/register",
        json={
            "phone_number": "+919876500222",
            "password": "StrongPassword123!",
            "display_name": "Mismatch",
            "verification_token": token_for_alice,
        },
    )
    assert mismatch_res.status_code == 400

    # Valid registration
    ok_res = client.post(
        "/api/v1/auth/register",
        json={
            "username": "alice_one",
            "phone_number": "+919876500111",
            "password": "StrongPassword123!",
            "display_name": "Alice One",
            "verification_token": token_for_alice,
        },
    )
    assert ok_res.status_code == 201

    # Duplicate phone and duplicate username rejected upfront at OTP request
    dup_phone_otp = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": "+919876500111", "purpose": "register"},
    )
    assert dup_phone_otp.status_code == 409

    dup_user_otp = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": "alice_one", "purpose": "register"},
    )
    assert dup_user_otp.status_code == 409

    # Race-condition duplicate using a pre-existing verified token also returns 409
    dup_res = client.post(
        "/api/v1/auth/register",
        json={
            "username": "alice_one_clone",
            "phone_number": "+919876500111",
            "password": "StrongPassword123!",
            "display_name": "Alice Duplicate",
            "verification_token": token_for_alice,
        },
    )
    assert dup_res.status_code == 409


def test_otp_resend_cooldown_and_rate_limit(
    client: TestClient, db_session: Session
) -> None:
    phone = "+919876500999"
    first = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": phone, "purpose": "register"},
    )
    assert first.status_code == 201
    first_data = first.json()
    assert first_data["resend_cooldown_seconds"] == 30

    # Immediate resend violates cooldown
    too_soon = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": phone, "purpose": "register"},
    )
    assert too_soon.status_code == 429
    assert "Retry-After" in too_soon.headers

    # Age challenges past cooldown up to rate limit (5 max in 15 min)
    for idx in range(4):
        latest = db_session.query(OtpChallenge).filter(OtpChallenge.identifier == phone).all()
        for row in latest:
            row.created_at = utc_now() - timedelta(seconds=60 * (idx + 1))
        db_session.commit()
        nxt = client.post(
            "/api/v1/auth/otp/request",
            json={"identifier": phone, "purpose": "register"},
        )
        assert nxt.status_code == 201

    # Older unverified challenge must now be expired/invalidated
    old_verify = client.post(
        "/api/v1/auth/otp/verify",
        json={"challenge_id": first_data["challenge_id"], "code": first_data["mock_otp"]},
    )
    assert old_verify.status_code == 400

    # 6th request within window triggers rate limit even after cooldown elapses
    for row in db_session.query(OtpChallenge).filter(OtpChallenge.identifier == phone).all():
        row.created_at = utc_now() - timedelta(seconds=60)
    db_session.commit()
    rate_limited = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": phone, "purpose": "register"},
    )
    assert rate_limited.status_code == 429


def test_profile_update_avatar_upload_and_single_use_ws_ticket(
    client: TestClient, db_session: Session
) -> None:
    verification_token = _verify_and_get_token(client, "avatar_user")
    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "username": "avatar_user",
            "password": "StrongPassword123!",
            "display_name": "Before Name",
            "verification_token": verification_token,
        },
    )
    assert reg_res.status_code == 201

    patch_res = client.patch(
        "/api/v1/auth/me",
        json={"display_name": "After Name", "about": "New status"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["display_name"] == "After Name"
    assert patch_res.json()["about"] == "New status"

    # Upload fake PNG bytes
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    upload_res = client.post(
        "/api/v1/auth/me/avatar",
        files={"file": ("avatar.png", png_bytes, "image/png")},
    )
    assert upload_res.status_code == 200
    avatar_url = upload_res.json()["avatar_url"]
    assert avatar_url.startswith("/api/v1/auth/avatars/")

    fetch_avatar = client.get(avatar_url)
    assert fetch_avatar.status_code == 200
    assert fetch_avatar.content == png_bytes

    # Single-use WS ticket
    ticket_res = client.post("/api/v1/auth/ws-ticket")
    assert ticket_res.status_code == 200
    raw_ticket = ticket_res.json()["ticket"]

    user_first = consume_ws_ticket(db_session, raw_ticket)
    assert user_first is not None
    assert user_first.username == "avatar_user"

    # Replay must fail
    user_second = consume_ws_ticket(db_session, raw_ticket)
    assert user_second is None

    # Unsafe avatar_url scheme must be rejected
    bad_avatar = client.patch(
        "/api/v1/auth/me",
        json={"avatar_url": "javascript:alert(1)"},
    )
    assert bad_avatar.status_code == 422


def test_cross_site_cookie_logout_flags(tmp_path) -> None:
    from fastapi.testclient import TestClient
    from sqlalchemy.orm import sessionmaker

    from app.core.config import Settings
    from app.db.base import Base
    from app.db.session import create_db_engine, get_db
    from app.main import create_app

    prod_settings = Settings(
        APP_ENV="production",
        JWT_SECRET_KEY="x" * 40,
        AUTH_COOKIE_SECURE=True,
        AUTH_COOKIE_SAMESITE="none",
        UPLOAD_DIR=str(tmp_path / "uploads"),
        DATABASE_URL=f"sqlite:///{(tmp_path / 'prod_cookie.db').as_posix()}",
    )
    engine = create_db_engine(prod_settings.DATABASE_URL)
    Base.metadata.create_all(bind=engine)
    SessionLocalTest = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    app = create_app()
    app.dependency_overrides[get_settings_dep := __import__("app.core.config", fromlist=["get_settings"]).get_settings] = lambda: prod_settings

    def _get_db():
        s = SessionLocalTest()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _get_db

    try:
        with TestClient(app, base_url="https://testserver") as c:
            otp_res = c.post("/api/v1/auth/otp/request", json={"identifier": "+919876500777"})
            assert otp_res.status_code == 201
            assert otp_res.json()["mock_otp"] is not None
            ver_res = c.post(
                "/api/v1/auth/otp/verify",
                json={"challenge_id": otp_res.json()["challenge_id"], "code": otp_res.json()["mock_otp"]},
            )
            assert ver_res.status_code == 200
            reg_res = c.post(
                "/api/v1/auth/register",
                json={
                    "phone_number": "+919876500777",
                    "password": "StrongPassword123!",
                    "display_name": "Cookie User",
                    "verification_token": ver_res.json()["verification_token"],
                },
            )
            assert reg_res.status_code == 201
            login_cookie = reg_res.headers.get("set-cookie", "").lower()
            assert "samesite=none" in login_cookie
            assert "secure" in login_cookie

            logout_res = c.post("/api/v1/auth/logout")
            assert logout_res.status_code == 200
            logout_cookie = logout_res.headers.get("set-cookie", "").lower()
            assert "samesite=none" in logout_cookie
            assert "secure" in logout_cookie
            assert "httponly" in logout_cookie
    finally:
        engine.dispose()
