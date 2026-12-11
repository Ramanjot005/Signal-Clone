from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, generate_uuid, utc_now

if TYPE_CHECKING:
    from app.models.user import User


class Contact(Base):
    """User-owned address book relationship to another registered user."""

    __tablename__ = "contacts"
    __table_args__ = (
        UniqueConstraint(
            "owner_id", "contact_user_id", name="uq_contacts_owner_contact"
        ),
        CheckConstraint("owner_id != contact_user_id", name="no_self_contact"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    contact_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    nickname: Mapped[str | None] = mapped_column(String(80), nullable=True)
    is_blocked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    owner: Mapped["User"] = relationship(
        back_populates="contacts",
        foreign_keys=[owner_id],
    )
    contact_user: Mapped["User"] = relationship(
        back_populates="contact_of",
        foreign_keys=[contact_user_id],
    )
