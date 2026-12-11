from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.user import UserOut


class ContactCreateIn(BaseModel):
    """Payload to add a contact by user ID or username/phone identifier."""

    contact_user_id: str | None = Field(default=None, min_length=1, max_length=36)
    identifier: str | None = Field(default=None, min_length=3, max_length=64)
    nickname: str | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def validate_target(self) -> "ContactCreateIn":
        if not self.contact_user_id and not self.identifier:
            raise ValueError("Provide either contact_user_id or identifier.")
        return self


class ContactUpdateIn(BaseModel):
    """Update contact nickname or block status."""

    nickname: str | None = Field(default=None, max_length=80)
    is_blocked: bool | None = None


class ContactOut(BaseModel):
    """Contact entry enriched with the target user's profile and presence."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    contact_user_id: str
    nickname: str | None = None
    is_blocked: bool
    created_at: datetime
    user: UserOut
