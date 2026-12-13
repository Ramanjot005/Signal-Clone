from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class AttachmentOut(BaseModel):
    """Metadata and protected download URL for an uploaded attachment."""

    id: str
    file_name: str
    mime_type: str
    file_size: int
    url: str
    created_at: datetime


class ReactionOut(BaseModel):
    """Emoji reaction attached to a message."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    message_id: str
    user_id: str
    emoji: str
    created_at: datetime


class MessageReceiptOut(BaseModel):
    """Per-recipient delivery and read receipt state."""

    model_config = ConfigDict(from_attributes=True)

    user_id: str
    status: Literal["sent", "delivered", "read"]
    delivered_at: datetime | None = None
    read_at: datetime | None = None


class MessageReplyPreviewOut(BaseModel):
    """Compact preview of the quoted parent message."""

    id: str
    sender_id: str | None = None
    sender_name: str
    content: str | None = None
    message_type: str
    is_deleted: bool = False


class MessageOut(BaseModel):
    """Serialized message with sender metadata, receipts, attachments, and reactions."""

    id: str
    conversation_id: str
    sender_id: str | None = None
    sender_name: str
    sender_avatar_url: str | None = None
    client_msg_id: str | None = None
    message_type: Literal["text", "attachment", "system"]
    content: str | None = None
    reply_to_id: str | None = None
    reply_to: MessageReplyPreviewOut | None = None
    is_deleted: bool
    created_at: datetime
    edited_at: datetime | None = None
    expires_at: datetime | None = None
    status: Literal["sent", "delivered", "read"]
    receipts: list[MessageReceiptOut] = []
    attachments: list[AttachmentOut] = []
    reactions: list[ReactionOut] = []


class MessageCreateIn(BaseModel):
    """Payload to send a text and/or attachment message."""

    content: str | None = Field(default=None, max_length=4000)
    client_msg_id: str | None = Field(default=None, min_length=1, max_length=64)
    reply_to_id: str | None = Field(default=None, max_length=36)
    attachment_ids: list[str] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def validate_non_empty(self) -> "MessageCreateIn":
        cleaned = self.content.strip() if self.content is not None else ""
        self.content = cleaned or None
        if not self.content and not self.attachment_ids:
            raise ValueError("Message must contain text content or at least one attachment.")
        return self


class MessageUpdateIn(BaseModel):
    """Payload to edit an existing text message."""

    content: str = Field(min_length=1, max_length=4000)

    @field_validator("content")
    @classmethod
    def clean_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Edited message content cannot be blank.")
        return cleaned


class MarkReadIn(BaseModel):
    """Optional upper message boundary when marking a chat as read."""

    up_to_message_id: str | None = Field(default=None, max_length=36)


class ReactionToggleIn(BaseModel):
    """Toggle an emoji reaction on a message."""

    emoji: str = Field(min_length=1, max_length=16)

    @field_validator("emoji")
    @classmethod
    def clean_emoji(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Reaction emoji cannot be blank.")
        return cleaned


class MessagesPageOut(BaseModel):
    """Cursor-paginated slice of conversation message history."""

    items: list[MessageOut]
    next_cursor: str | None = None
    has_more: bool
