import pytest
from pydantic import ValidationError

from app.core.config import DEV_DEFAULT_SECRET, Settings


def test_production_rejects_default_or_short_jwt_secret() -> None:
    with pytest.raises(ValidationError):
        Settings(APP_ENV="production", JWT_SECRET_KEY=DEV_DEFAULT_SECRET)

    with pytest.raises(ValidationError):
        Settings(APP_ENV="production", JWT_SECRET_KEY="short-secret")

    prod = Settings(
        APP_ENV="production",
        JWT_SECRET_KEY="a" * 40,
        AUTH_COOKIE_SECURE=True,
        AUTH_COOKIE_SAMESITE="none",
    )
    assert prod.APP_ENV == "production"
    assert prod.SEED_DEMO_DATA is False


def test_samesite_none_requires_secure_cookie() -> None:
    with pytest.raises(ValidationError):
        Settings(AUTH_COOKIE_SAMESITE="none", AUTH_COOKIE_SECURE=False)


def test_mock_otp_enabled_toggle() -> None:
    default_prod = Settings(
        APP_ENV="production",
        JWT_SECRET_KEY="a" * 40,
        AUTH_COOKIE_SECURE=True,
        AUTH_COOKIE_SAMESITE="none",
    )
    assert default_prod.MOCK_OTP_ENABLED is True

    disabled = Settings(
        APP_ENV="production",
        JWT_SECRET_KEY="a" * 40,
        AUTH_COOKIE_SECURE=True,
        AUTH_COOKIE_SAMESITE="none",
        MOCK_OTP_ENABLED=False,
    )
    assert disabled.MOCK_OTP_ENABLED is False


def test_cors_origins_accepts_csv_and_json_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ORIGINS", "https://app.example.com, https://admin.example.com")
    csv_settings = Settings()
    assert csv_settings.CORS_ORIGINS == [
        "https://app.example.com",
        "https://admin.example.com",
    ]

    monkeypatch.setenv("CORS_ORIGINS", '["https://json.example.com"]')
    json_settings = Settings()
    assert json_settings.CORS_ORIGINS == ["https://json.example.com"]
