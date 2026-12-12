from datetime import datetime, timedelta
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import and_, delete, desc, or_, select, tuple_
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.config import Settings
from app.db.base import ensure_utc, utc_now
from app.models.contact import Contact
from app.models.conversation import Conversation, ConversationMember
from app.models.message import Attachment, Message, MessageReceipt, Reaction
from app.schemas.message import (
    MessageCreateIn,
    MessageOut,
    MessageReceiptOut,
    MessageReplyPreviewOut,
    MessagesPageOut,
    ReactionOut,
)
from app.services.attachment_service import serialize_attachment


def require_conversation_member(
    db: Session, conversation_id: str, user_id: str
) -> tuple[Conversation, ConversationMember]:
    """Verify conversation exists and user is a member; raise 404/403 otherwise."""
    conversation = db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    member = db.scalar(
        select(ConversationMember).where(
            and_(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == user_id,
            )
        )
    )
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this conversation.",
        )
    return conversation, member


def _ensure_direct_messaging_not_blocked(
    db: Session, user_a_id: str, user_b_id: str
) -> None:
    """Reject direct messages if either participant has blocked the other."""
    blocked = db.scalar(
        select(Contact.id).where(
            and_(
                Contact.is_blocked.is_(True),
                or_(
                    and_(
                        Contact.owner_id == user_a_id,
                        Contact.contact_user_id == user_b_id,
                    ),
                    and_(
                        Contact.owner_id == user_b_id,
                        Contact.contact_user_id == user_a_id,
                    ),
                ),
            )
        )
    )
    if blocked is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Direct messaging is unavailable between these users.",
        )


def _compute_message_status(
    message: Message, viewer_id: str
) -> Literal["sent", "delivered", "read"]:
    """Compute aggregate Signal-style status for a message."""
    if message.message_type == "system" or not message.receipts:
        return "sent"

    if message.sender_id == viewer_id or message.sender_id is None:
        statuses = [r.status for r in message.receipts]
        if statuses and all(s == "read" for s in statuses):
            return "read"
        if any(s in {"delivered", "read"} for s in statuses):
            return "delivered"
        return "sent"

    for r in message.receipts:
        if r.user_id == viewer_id:
            return r.status  # type: ignore[return-value]
    return "sent"


def active_message_filter(now: datetime | None = None):
    """SQL predicate excluding disappearing messages whose expiration has elapsed."""
    current = now or utc_now()
    return or_(Message.expires_at.is_(None), Message.expires_at > current)


def is_message_expired(message: Message, now: datetime | None = None) -> bool:
    """Return True when a disappearing message has passed its expires_at timestamp."""
    if message.expires_at is None:
        return False
    return ensure_utc(message.expires_at) <= (now or utc_now())


def serialize_message(
    message: Message, viewer_id: str, api_prefix: str
) -> MessageOut:
    """Serialize a Message ORM graph into MessageOut."""
    sender_name = (
        message.sender.display_name
        if message.sender is not None
        else "System"
    )
    sender_avatar = message.sender.avatar_url if message.sender is not None else None

    reply_preview: MessageReplyPreviewOut | None = None
    if message.reply_to is not None:
        reply_sender = (
            message.reply_to.sender.display_name
            if message.reply_to.sender is not None
            else "System"
        )
        reply_unavailable = (
            message.reply_to.is_deleted or is_message_expired(message.reply_to)
        )
        reply_preview = MessageReplyPreviewOut(
            id=message.reply_to.id,
            sender_id=message.reply_to.sender_id,
            sender_name=reply_sender,
            content=None if reply_unavailable else message.reply_to.content,
            message_type=message.reply_to.message_type,
            is_deleted=message.reply_to.is_deleted,
        )

    is_deleted = bool(message.is_deleted)
    return MessageOut(
        id=message.id,
        conversation_id=message.conversation_id,
        sender_id=message.sender_id,
        sender_name=sender_name,
        sender_avatar_url=sender_avatar,
        client_msg_id=message.client_msg_id,
        message_type=message.message_type,  # type: ignore[arg-type]
        content=None if is_deleted else message.content,
        reply_to_id=message.reply_to_id,
        reply_to=reply_preview,
        is_deleted=is_deleted,
        created_at=message.created_at,
        edited_at=message.edited_at,
        expires_at=message.expires_at,
        status=_compute_message_status(message, viewer_id),
        receipts=[
            MessageReceiptOut(
                user_id=r.user_id,
                status=r.status,  # type: ignore[arg-type]
                delivered_at=r.delivered_at,
                read_at=r.read_at,
            )
            for r in message.receipts
        ],
        attachments=(
            []
            if is_deleted
            else [
                serialize_attachment(att, api_prefix) for att in message.attachments
            ]
        ),
        reactions=(
            []
            if is_deleted
            else [ReactionOut.model_validate(rx) for rx in message.reactions]
        ),
    )


def _load_message_graph(db: Session, message_id: str) -> Message:
    stmt = (
        select(Message)
        .options(
            joinedload(Message.sender),
            joinedload(Message.reply_to).joinedload(Message.sender),
            selectinload(Message.receipts),
            selectinload(Message.attachments),
            selectinload(Message.reactions),
        )
        .where(Message.id == message_id)
    )
    msg = db.scalar(stmt)
    if msg is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found.",
        )
    return msg


def list_messages(
    db: Session,
    settings: Settings,
    conversation_id: str,
    user_id: str,
    *,
    before_id: str | None = None,
    limit: int = 50,
) -> MessagesPageOut:
    """Return cursor-paginated message history ordered oldest -> newest."""
    require_conversation_member(db, conversation_id, user_id)

    stmt = (
        select(Message)
        .options(
            joinedload(Message.sender),
            joinedload(Message.reply_to).joinedload(Message.sender),
            selectinload(Message.receipts),
            selectinload(Message.attachments),
            selectinload(Message.reactions),
        )
        .where(
            and_(
                Message.conversation_id == conversation_id,
                active_message_filter(),
            )
        )
    )

    if before_id:
        cursor_msg = db.get(Message, before_id)
        if cursor_msg is None or cursor_msg.conversation_id != conversation_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid pagination cursor.",
            )
        stmt = stmt.where(
            tuple_(Message.created_at, Message.id)
            < tuple_(cursor_msg.created_at, cursor_msg.id)
        )

    stmt = stmt.order_by(desc(Message.created_at), desc(Message.id)).limit(limit + 1)
    rows = list(db.scalars(stmt).all())

    has_more = len(rows) > limit
    page_rows = rows[:limit]
    page_rows.reverse()  # chronological order within the returned slice

    next_cursor = page_rows[0].id if has_more and page_rows else None
    items = [
        serialize_message(m, user_id, settings.API_V1_PREFIX) for m in page_rows
    ]
    return MessagesPageOut(items=items, next_cursor=next_cursor, has_more=has_more)


def send_message(
    db: Session,
    settings: Settings,
    conversation_id: str,
    sender_id: str,
    payload: MessageCreateIn,
) -> tuple[MessageOut, list[str], bool]:
    """
    Persist a message + per-recipient receipts in SQLite before WS broadcast.

    Returns (serialized_message, recipient_user_ids, is_duplicate).
    """
    conversation, _ = require_conversation_member(db, conversation_id, sender_id)

    member_ids = list(
        db.scalars(
            select(ConversationMember.user_id).where(
                ConversationMember.conversation_id == conversation_id
            )
        ).all()
    )
    recipient_ids = [uid for uid in member_ids if uid != sender_id]

    # Idempotency check using client_msg_id
    if payload.client_msg_id:
        existing = db.scalar(
            select(Message).where(
                and_(
                    Message.sender_id == sender_id,
                    Message.client_msg_id == payload.client_msg_id,
                )
            )
        )
        if existing is not None:
            loaded = _load_message_graph(db, existing.id)
            return (
                serialize_message(loaded, sender_id, settings.API_V1_PREFIX),
                recipient_ids,
                True,
            )

    if conversation.type == "direct" and recipient_ids:
        _ensure_direct_messaging_not_blocked(db, sender_id, recipient_ids[0])

    if payload.reply_to_id:
        parent = db.get(Message, payload.reply_to_id)
        if (
            parent is None
            or parent.conversation_id != conversation_id
            or is_message_expired(parent)
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Reply target message does not belong to this conversation.",
            )

    attachments_to_link: list[Attachment] = []
    if payload.attachment_ids:
        attachments_to_link = list(
            db.scalars(
                select(Attachment).where(
                    Attachment.id.in_(payload.attachment_ids)
                )
            ).all()
        )
        if len(attachments_to_link) != len(set(payload.attachment_ids)):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="One or more attachment IDs do not exist.",
            )
        for att in attachments_to_link:
            if att.uploader_id != sender_id or att.message_id is not None:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Attachment cannot be linked to this message.",
                )

    now = utc_now()
    msg_type = "attachment" if attachments_to_link and not payload.content else "text"
    expires_at = (
        now + timedelta(seconds=conversation.disappearing_timer_seconds)
        if conversation.disappearing_timer_seconds
        else None
    )

    message = Message(
        conversation_id=conversation_id,
        sender_id=sender_id,
        client_msg_id=payload.client_msg_id,
        message_type=msg_type,
        content=payload.content,
        reply_to_id=payload.reply_to_id,
        created_at=now,
        expires_at=expires_at,
    )
    db.add(message)
    db.flush()

    for att in attachments_to_link:
        att.message_id = message.id

    for recipient_id in recipient_ids:
        db.add(
            MessageReceipt(
                message_id=message.id,
                user_id=recipient_id,
                status="sent",
            )
        )

    conversation.last_message_at = now
    db.commit()

    loaded = _load_message_graph(db, message.id)
    return (
        serialize_message(loaded, sender_id, settings.API_V1_PREFIX),
        recipient_ids,
        False,
    )


def mark_messages_delivered(
    db: Session,
    conversation_id: str,
    user_id: str,
    message_ids: list[str],
) -> list[tuple[str, str]]:
    """
    Mark 'sent' receipts as 'delivered' for a recipient.

    Returns list of (message_id, sender_id) pairs that transitioned.
    """
    require_conversation_member(db, conversation_id, user_id)
    if not message_ids:
        return []

    stmt = (
        select(MessageReceipt)
        .join(Message, Message.id == MessageReceipt.message_id)
        .options(joinedload(MessageReceipt.message))
        .where(
            and_(
                Message.conversation_id == conversation_id,
                MessageReceipt.message_id.in_(message_ids),
                MessageReceipt.user_id == user_id,
                MessageReceipt.status == "sent",
                active_message_filter(),
            )
        )
    )
    receipts = list(db.scalars(stmt).all())
    if not receipts:
        return []

    now = utc_now()
    updated: list[tuple[str, str]] = []
    for receipt in receipts:
        receipt.status = "delivered"
        receipt.delivered_at = now
        if receipt.message.sender_id:
            updated.append((receipt.message_id, receipt.message.sender_id))

    db.commit()
    return updated


def mark_conversation_read(
    db: Session,
    conversation_id: str,
    user_id: str,
    up_to_message_id: str | None = None,
) -> list[tuple[str, str]]:
    """
    Mark unread receipts in a conversation as 'read' for user_id.

    Returns list of (message_id, sender_id) pairs that transitioned.
    """
    require_conversation_member(db, conversation_id, user_id)

    cutoff_msg: Message | None = None
    if up_to_message_id:
        cutoff_msg = db.get(Message, up_to_message_id)
        if cutoff_msg is None or cutoff_msg.conversation_id != conversation_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid up_to_message_id for conversation.",
            )

    conditions = [
        Message.conversation_id == conversation_id,
        MessageReceipt.user_id == user_id,
        MessageReceipt.status != "read",
        active_message_filter(),
    ]
    if cutoff_msg is not None:
        conditions.append(
            tuple_(Message.created_at, Message.id)
            <= tuple_(cutoff_msg.created_at, cutoff_msg.id)
        )

    stmt = (
        select(MessageReceipt)
        .join(Message, Message.id == MessageReceipt.message_id)
        .options(joinedload(MessageReceipt.message))
        .where(and_(*conditions))
    )
    receipts = list(db.scalars(stmt).all())
    if not receipts:
        return []

    now = utc_now()
    updated: list[tuple[str, str]] = []
    for receipt in receipts:
        if receipt.delivered_at is None:
            receipt.delivered_at = now
        receipt.status = "read"
        receipt.read_at = now
        if receipt.message.sender_id:
            updated.append((receipt.message_id, receipt.message.sender_id))

    db.commit()
    return updated


def toggle_reaction(
    db: Session,
    message_id: str,
    user_id: str,
    emoji: str,
) -> tuple[str, list[ReactionOut]]:
    """Add or remove a user's emoji reaction on a message in an authorized chat."""
    message = db.get(Message, message_id)
    if message is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found.",
        )

    require_conversation_member(db, message.conversation_id, user_id)
    if message.is_deleted or is_message_expired(message):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot react to a deleted or expired message.",
        )

    existing = db.scalar(
        select(Reaction).where(
            and_(
                Reaction.message_id == message_id,
                Reaction.user_id == user_id,
                Reaction.emoji == emoji,
            )
        )
    )
    if existing is not None:
        db.delete(existing)
    else:
        db.add(Reaction(message_id=message_id, user_id=user_id, emoji=emoji))

    db.commit()

    reactions = list(
        db.scalars(
            select(Reaction)
            .where(Reaction.message_id == message_id)
            .order_by(Reaction.created_at.asc())
        ).all()
    )
    return message.conversation_id, [
        ReactionOut.model_validate(r) for r in reactions
    ]


def search_messages(
    db: Session,
    settings: Settings,
    user_id: str,
    query: str,
    conversation_id: str | None = None,
    limit: int = 30,
) -> list[MessageOut]:
    """Search message text only within conversations the user belongs to."""
    cleaned = query.strip()
    if not cleaned:
        return []

    if conversation_id:
        require_conversation_member(db, conversation_id, user_id)
        conv_ids = [conversation_id]
    else:
        conv_ids = list(
            db.scalars(
                select(ConversationMember.conversation_id).where(
                    ConversationMember.user_id == user_id
                )
            ).all()
        )
        if not conv_ids:
            return []

    stmt = (
        select(Message)
        .options(
            joinedload(Message.sender),
            joinedload(Message.reply_to).joinedload(Message.sender),
            selectinload(Message.receipts),
            selectinload(Message.attachments),
            selectinload(Message.reactions),
        )
        .where(
            and_(
                Message.conversation_id.in_(conv_ids),
                Message.is_deleted.is_(False),
                active_message_filter(),
                Message.content.ilike(f"%{cleaned}%"),
            )
        )
        .order_by(desc(Message.created_at))
        .limit(limit)
    )
    rows = list(db.scalars(stmt).all())
    return [serialize_message(m, user_id, settings.API_V1_PREFIX) for m in rows]


def get_conversation_member_ids(db: Session, conversation_id: str) -> list[str]:
    """Return all user IDs belonging to a conversation."""
    return list(
        db.scalars(
            select(ConversationMember.user_id).where(
                ConversationMember.conversation_id == conversation_id
            )
        ).all()
    )


def edit_message(
    db: Session,
    settings: Settings,
    message_id: str,
    user_id: str,
    new_content: str,
) -> tuple[MessageOut, list[str]]:
    """Edit the content of a user's own non-deleted, non-expired message."""
    message = _load_message_graph(db, message_id)
    require_conversation_member(db, message.conversation_id, user_id)

    if message.sender_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only edit your own messages.",
        )
    if message.message_type == "system":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="System messages cannot be edited.",
        )
    if message.is_deleted or is_message_expired(message):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Deleted or expired messages cannot be edited.",
        )

    message.content = new_content
    message.edited_at = utc_now()
    db.commit()

    loaded = _load_message_graph(db, message_id)
    member_ids = get_conversation_member_ids(db, message.conversation_id)
    return serialize_message(loaded, user_id, settings.API_V1_PREFIX), member_ids


def delete_message(
    db: Session,
    settings: Settings,
    message_id: str,
    user_id: str,
) -> tuple[MessageOut, list[str]]:
    """Soft-delete a user's own message while preserving conversation history safely."""
    message = _load_message_graph(db, message_id)
    require_conversation_member(db, message.conversation_id, user_id)

    if message.sender_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own messages.",
        )
    if message.message_type == "system":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="System messages cannot be deleted.",
        )
    if is_message_expired(message):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Expired messages cannot be deleted.",
        )

    if not message.is_deleted:
        message.is_deleted = True
        message.content = None
        message.edited_at = utc_now()
        db.execute(delete(Reaction).where(Reaction.message_id == message.id))
        db.commit()

    loaded = _load_message_graph(db, message_id)
    member_ids = get_conversation_member_ids(db, message.conversation_id)
    return serialize_message(loaded, user_id, settings.API_V1_PREFIX), member_ids


def get_peer_user_ids_for_presence(db: Session, user_id: str) -> list[str]:
    """Return unique user IDs who share at least one conversation or contact with user_id."""
    conv_ids = select(ConversationMember.conversation_id).where(
        ConversationMember.user_id == user_id
    )
    conv_peers = set(
        db.scalars(
            select(ConversationMember.user_id).where(
                and_(
                    ConversationMember.conversation_id.in_(conv_ids),
                    ConversationMember.user_id != user_id,
                )
            )
        ).all()
    )
    contact_owners = set(
        db.scalars(
            select(Contact.owner_id).where(Contact.contact_user_id == user_id)
        ).all()
    )
    contact_targets = set(
        db.scalars(
            select(Contact.contact_user_id).where(Contact.owner_id == user_id)
        ).all()
    )
    return list(conv_peers | contact_owners | contact_targets)
