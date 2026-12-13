import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.user import UserOut, validate_safe_avatar_url

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_]{3,32}$")
PHONE_RE = re.compile(r"^\+?[1-9]\d{6,14}$")


def normalize_identifier(value: str) -> str:
    """Normalize a username or phone number identifier."""
    cleaned = value.strip()
    if cleaned.startswith("@"):
        cleaned = cleaned[1:]
    compact = (
        cleaned.replace(" ", "")
        .replace("-", "")
        .replace("(", "")
        .replace(")", "")
    )
    if PHONE_RE.match(compact):
        return compact if compact.startswith("+") else f"+{compact}"
    return cleaned.lower()


class OtpRequestIn(BaseModel):
    """Request a mock OTP verification challenge."""

    identifier: str = Field(min_length=3, max_length=64)
    purpose: Literal["register"] = "register"

    @field_validator("identifier")
    @classmethod
    def validate_identifier(cls, value: str) -> str:
        normalized = normalize_identifier(value)
        if not (USERNAME_RE.match(normalized) or PHONE_RE.match(normalized)):
            raise ValueError(
                "Identifier must be a valid username (3-32 alphanumeric/underscore) or phone number."
            )
        return normalized


class OtpRequestOut(BaseModel):
    """Response from requesting a mock OTP challenge."""

    challenge_id: str
    identifier: str
    expires_in_seconds: int
    max_attempts: int
    resend_cooldown_seconds: int = 30
    mock_otp: str | None = None


class OtpVerifyIn(BaseModel):
    """Submit a 6-digit OTP code for verification."""

    challenge_id: str = Field(min_length=1, max_length=36)
    code: str = Field(pattern=r"^\d{6}$")


class OtpVerifyOut(BaseModel):
    """Verification result containing a short-lived registration token."""

    verified: bool
    identifier: str
    verification_token: str


class RegisterIn(BaseModel):
    """User registration payload requiring verified OTP token."""

    username: str | None = Field(default=None, min_length=3, max_length=32)
    phone_number: str | None = Field(default=None, min_length=7, max_length=20)
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=1, max_length=80)
    about: str | None = Field(default=None, max_length=255)
    avatar_url: str | None = Field(default=None, max_length=500)
    verification_token: str = Field(min_length=10)

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lstrip("@").lower()
        if not USERNAME_RE.match(cleaned):
            raise ValueError(
                "Username must be 3-32 characters of letters, numbers, or underscores."
            )
        return cleaned

    @field_validator("phone_number")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        compact = (
            value.strip()
            .replace(" ", "")
            .replace("-", "")
            .replace("(", "")
            .replace(")", "")
        )
        if not compact.startswith("+"):
            compact = f"+{compact}"
        if not PHONE_RE.match(compact):
            raise ValueError("Phone number must contain 7-15 digits (E.164 format).")
        return compact

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Display name cannot be blank.")
        return cleaned

    @field_validator("avatar_url")
    @classmethod
    def check_avatar_url(cls, value: str | None) -> str | None:
        return validate_safe_avatar_url(value)

    @model_validator(mode="after")
    def ensure_username_or_phone(self) -> "RegisterIn":
        if not self.username and not self.phone_number:
            raise ValueError("Either username or phone_number must be provided.")
        return self


class LoginIn(BaseModel):
    """Login credentials using username or phone number."""

    identifier: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("identifier")
    @classmethod
    def normalize_login_identifier(cls, value: str) -> str:
        return normalize_identifier(value)


class AuthOut(BaseModel):
    """Authenticated user profile and bearer token."""

    user: UserOut
    access_token: str
    token_type: str = "bearer"


class WsTicketOut(BaseModel):
    """Single-use WebSocket authentication ticket."""

    ticket: str
    expires_in_seconds: int
