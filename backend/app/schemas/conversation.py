from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.message import MessageOut
from app.schemas.user import UserOut


class ConversationMemberOut(BaseModel):
    """Member entry within a conversation."""

    user_id: str
    role: Literal["admin", "member"]
    is_muted: bool
    joined_at: datetime
    user: UserOut


class ConversationOut(BaseModel):
    """Conversation summary and membership list."""

    id: str
    type: Literal["direct", "group"]
    name: str | None = None
    description: str | None = None
    avatar_url: str | None = None
    created_by: str | None = None
    last_message_at: datetime | None = None
    created_at: datetime
    members: list[ConversationMemberOut]
    last_message: MessageOut | None = None
    unread_count: int = 0


class DirectConversationCreateIn(BaseModel):
    """Create or fetch a 1:1 conversation with another user."""

    peer_user_id: str = Field(min_length=1, max_length=36)


class GroupConversationCreateIn(BaseModel):
    """Create a new group conversation."""

    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    member_ids: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Group name cannot be blank.")
        return cleaned


class GroupConversationUpdateIn(BaseModel):
    """Admin-only update of group metadata."""

    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def clean_optional_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Group name cannot be blank.")
        return cleaned


class GroupMembersAddIn(BaseModel):
    """Add one or more users to a group conversation."""

    user_ids: list[str] = Field(min_length=1, max_length=50)


class GroupMemberRoleUpdateIn(BaseModel):
    """Promote or demote a group member."""

    role: Literal["admin", "member"]
