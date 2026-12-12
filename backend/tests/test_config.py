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
