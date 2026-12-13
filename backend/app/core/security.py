import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from jwt import InvalidTokenError
from pwdlib import PasswordHash

from app.core.config import get_settings

password_hasher = PasswordHash.recommended()


class TokenValidationError(Exception):
    """Raised when a JWT fails signature, expiry, or claim validation."""


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2."""
    return password_hasher.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a stored Argon2 hash."""
    return password_hasher.verify(plain_password, hashed_password)


def hash_secret_value(raw_value: str) -> str:
    """Return a SHA-256 digest for short-lived OTP codes and WS tickets."""
    return hashlib.sha256(raw_value.encode("utf-8")).hexdigest()


def verify_secret_value(raw_value: str, expected_digest: str) -> bool:
    """Constant-time comparison for hashed OTP codes and WS tickets."""
    computed = hash_secret_value(raw_value)
    return hmac.compare_digest(computed, expected_digest)


def generate_otp_code() -> str:
    """Generate a cryptographically random 6-digit numeric OTP code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def generate_ws_ticket() -> str:
    """Generate a high-entropy single-use WebSocket authentication ticket."""
    return secrets.token_urlsafe(32)


def create_access_token(
    user_id: str,
    expires_delta: timedelta | None = None,
    token_version: int = 1,
) -> str:
    """Create a signed JWT access token for an authenticated user."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expire = now + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    payload = {
        "sub": user_id,
        "type": "access",
        "tv": token_version,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(
        payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM
    )


def create_verification_token(challenge_id: str, identifier: str) -> str:
    """Create a short-lived signed token proving mock OTP verification succeeded."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=15)
    payload = {
        "sub": identifier,
        "challenge_id": challenge_id,
        "type": "otp_verified",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(
        payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM
    )


def decode_token(token: str, expected_type: str) -> dict[str, Any]:
    """Decode and validate a JWT and enforce its expected token type."""
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except InvalidTokenError as exc:
        raise TokenValidationError("Invalid or expired token.") from exc

    if payload.get("type") != expected_type or not payload.get("sub"):
        raise TokenValidationError("Token claim validation failed.")

    return payload
