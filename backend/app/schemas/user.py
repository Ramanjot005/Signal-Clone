from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


def validate_safe_avatar_url(value: str | None) -> str | None:
    """Allow only relative API paths or http(s) URLs for avatar references."""
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if not (
        cleaned.startswith("/")
        or cleaned.startswith("https://")
        or cleaned.startswith("http://")
    ):
        raise ValueError("Avatar URL must be a relative path or http(s) URL.")
    return cleaned


class UserOut(BaseModel):
    """Publicly safe representation of a user profile."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    username: str | None = None
    phone_number: str | None = None
    display_name: str
    avatar_url: str | None = None
    about: str | None = None
    is_verified: bool
    is_online: bool
    last_seen_at: datetime | None = None
    created_at: datetime


class UserProfileUpdateIn(BaseModel):
    """Fields the authenticated user may update on their own profile."""

    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    about: str | None = Field(default=None, max_length=255)
    avatar_url: str | None = Field(default=None, max_length=500)

    @field_validator("avatar_url")
    @classmethod
    def check_avatar_url(cls, value: str | None) -> str | None:
        return validate_safe_avatar_url(value)
