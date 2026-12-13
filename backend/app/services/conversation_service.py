from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import and_, case, desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.config import Settings
from app.db.base import utc_now
from app.models.conversation import Conversation, ConversationMember
from app.models.message import Message, MessageReceipt
from app.models.user import User
from app.schemas.conversation import (
    ConversationMemberOut,
    ConversationOut,
    GroupConversationCreateIn,
    GroupConversationUpdateIn,
)
from app.schemas.user import UserOut
from app.services.auth_service import ALLOWED_AVATAR_TYPES
from app.services.message_service import (
    _load_message_graph,
    active_message_filter,
    require_conversation_member,
    serialize_message,
)


def _require_group_admin(
    db: Session, conversation_id: str, user_id: str
) -> tuple[Conversation, ConversationMember]:
    conversation, member = require_conversation_member(
        db, conversation_id, user_id
    )
    if conversation.type != "group":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This operation is only supported for group conversations.",
        )
    if member.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only group administrators can perform this action.",
        )
    return conversation, member


def _build_conversation_out(
    settings: Settings,
    conversation: Conversation,
    viewer_id: str,
    last_msg_row: Message | None,
    unread_count: int,
) -> ConversationOut:
    members = sorted(
        conversation.members,
        key=lambda m: (0 if m.role == "admin" else 1, m.user.display_name.lower()),
    )
    return ConversationOut(
        id=conversation.id,
        type=conversation.type,  # type: ignore[arg-type]
        name=conversation.name,
        description=conversation.description,
        avatar_url=conversation.avatar_url,
        disappearing_timer_seconds=conversation.disappearing_timer_seconds,
        created_by=conversation.created_by,
        last_message_at=conversation.last_message_at,
        created_at=conversation.created_at,
        members=[
            ConversationMemberOut(
                user_id=m.user_id,
                role=m.role,  # type: ignore[arg-type]
                is_muted=m.is_muted,
                joined_at=m.joined_at,
                user=UserOut.model_validate(m.user),
            )
            for m in members
        ],
        last_message=(
            serialize_message(last_msg_row, viewer_id, settings.API_V1_PREFIX)
            if last_msg_row is not None
            else None
        ),
        unread_count=int(unread_count),
    )


def _serialize_conversations_batch(
    db: Session,
    settings: Settings,
    conversations: list[Conversation],
    viewer_id: str,
) -> list[ConversationOut]:
    """Batch-load latest non-expired messages and unread counts to avoid N+1 queries."""
    if not conversations:
        return []

    conv_ids = [c.id for c in conversations]
    now = utc_now()
    active_filter = active_message_filter(now)

    ranked_subq = (
        select(
            Message.id.label("msg_id"),
            func.row_number()
            .over(
                partition_by=Message.conversation_id,
                order_by=(desc(Message.created_at), desc(Message.id)),
            )
            .label("rn"),
        )
        .where(and_(Message.conversation_id.in_(conv_ids), active_filter))
        .subquery()
    )
    latest_msgs = list(
        db.scalars(
            select(Message)
            .join(ranked_subq, Message.id == ranked_subq.c.msg_id)
            .options(
                joinedload(Message.sender),
                joinedload(Message.reply_to).joinedload(Message.sender),
                selectinload(Message.receipts),
                selectinload(Message.attachments),
                selectinload(Message.reactions),
            )
            .where(ranked_subq.c.rn == 1)
        ).all()
    )
    last_msg_map = {m.conversation_id: m for m in latest_msgs}

    unread_rows = db.execute(
        select(Message.conversation_id, func.count(MessageReceipt.id))
        .join(Message, Message.id == MessageReceipt.message_id)
        .where(
            and_(
                Message.conversation_id.in_(conv_ids),
                MessageReceipt.user_id == viewer_id,
                MessageReceipt.status != "read",
                active_filter,
            )
        )
        .group_by(Message.conversation_id)
    ).all()
    unread_map = {conv_id: int(count) for conv_id, count in unread_rows}

    return [
        _build_conversation_out(
            settings,
            conv,
            viewer_id,
            last_msg_map.get(conv.id),
            unread_map.get(conv.id, 0),
        )
        for conv in conversations
    ]


def _serialize_conversation(
    db: Session,
    settings: Settings,
    conversation: Conversation,
    viewer_id: str,
) -> ConversationOut:
    return _serialize_conversations_batch(db, settings, [conversation], viewer_id)[0]


def _load_conversation_with_members(
    db: Session, conversation_id: str
) -> Conversation:
    conv = db.scalar(
        select(Conversation)
        .options(
            selectinload(Conversation.members).joinedload(
                ConversationMember.user
            )
        )
        .where(Conversation.id == conversation_id)
    )
    if conv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )
    return conv


def list_conversations(
    db: Session, settings: Settings, user_id: str
) -> list[ConversationOut]:
    """List all conversations the user belongs to, sorted by latest activity."""
    sort_ts = case(
        (Conversation.last_message_at.is_not(None), Conversation.last_message_at),
        else_=Conversation.created_at,
    )
    stmt = (
        select(Conversation)
        .join(
            ConversationMember,
            ConversationMember.conversation_id == Conversation.id,
        )
        .options(
            selectinload(Conversation.members).joinedload(
                ConversationMember.user
            )
        )
        .where(ConversationMember.user_id == user_id)
        .order_by(desc(sort_ts))
    )
    convs = list(db.scalars(stmt).all())
    return _serialize_conversations_batch(db, settings, convs, user_id)


def get_conversation_detail(
    db: Session, settings: Settings, conversation_id: str, user_id: str
) -> ConversationOut:
    """Return conversation details after verifying membership."""
    require_conversation_member(db, conversation_id, user_id)
    conv = _load_conversation_with_members(db, conversation_id)
    return _serialize_conversation(db, settings, conv, user_id)


def get_or_create_direct_conversation(
    db: Session, settings: Settings, current_user_id: str, peer_user_id: str
) -> ConversationOut:
    """Get or atomically create a unique 1:1 conversation between two users."""
    if peer_user_id == current_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create a direct conversation with yourself.",
        )

    peer = db.get(User, peer_user_id)
    if peer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Peer user not found.",
        )

    direct_key = Conversation.make_direct_key(current_user_id, peer_user_id)
    existing = db.scalar(
        select(Conversation).where(Conversation.direct_key == direct_key)
    )
    if existing is None:
        conv = Conversation(
            type="direct",
            direct_key=direct_key,
            created_by=current_user_id,
        )
        db.add(conv)
        try:
            db.flush()
            db.add_all(
                [
                    ConversationMember(
                        conversation_id=conv.id,
                        user_id=current_user_id,
                        role="member",
                    ),
                    ConversationMember(
                        conversation_id=conv.id,
                        user_id=peer_user_id,
                        role="member",
                    ),
                ]
            )
            db.commit()
            conv_id = conv.id
        except IntegrityError:
            db.rollback()
            existing = db.scalar(
                select(Conversation).where(Conversation.direct_key == direct_key)
            )
            if existing is None:
                raise
            conv_id = existing.id
    else:
        conv_id = existing.id

    loaded = _load_conversation_with_members(db, conv_id)
    return _serialize_conversation(db, settings, loaded, current_user_id)


def create_group_conversation(
    db: Session,
    settings: Settings,
    creator_id: str,
    payload: GroupConversationCreateIn,
) -> ConversationOut:
    """Create a group conversation with creator as admin and initial members."""
    unique_other_ids = [
        uid for uid in dict.fromkeys(payload.member_ids) if uid != creator_id
    ]
    if unique_other_ids:
        found_users = list(
            db.scalars(select(User).where(User.id.in_(unique_other_ids))).all()
        )
        if len(found_users) != len(unique_other_ids):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="One or more selected member IDs do not exist.",
            )

    now = utc_now()
    conv = Conversation(
        type="group",
        direct_key=None,
        name=payload.name,
        description=payload.description.strip() if payload.description else None,
        created_by=creator_id,
        last_message_at=now,
    )
    db.add(conv)
    db.flush()

    members = [
        ConversationMember(
            conversation_id=conv.id, user_id=creator_id, role="admin"
        )
    ] + [
        ConversationMember(
            conversation_id=conv.id, user_id=uid, role="member"
        )
        for uid in unique_other_ids
    ]
    db.add_all(members)

    creator = db.get(User, creator_id)
    creator_name = creator.display_name if creator else "Someone"
    sys_msg = Message(
        conversation_id=conv.id,
        sender_id=None,
        message_type="system",
        content=f'{creator_name} created group "{payload.name}"',
        created_at=now,
    )
    db.add(sys_msg)
    db.commit()

    loaded = _load_conversation_with_members(db, conv.id)
    return _serialize_conversation(db, settings, loaded, creator_id)


def update_group_conversation(
    db: Session,
    settings: Settings,
    conversation_id: str,
    user_id: str,
    payload: GroupConversationUpdateIn,
) -> ConversationOut:
    """Admin-only update of group name or description."""
    conv, _ = _require_group_admin(db, conversation_id, user_id)
    if payload.name is not None:
        conv.name = payload.name
    if payload.description is not None:
        conv.description = payload.description.strip() or None
    db.commit()

    loaded = _load_conversation_with_members(db, conversation_id)
    return _serialize_conversation(db, settings, loaded, user_id)


async def save_group_avatar(
    db: Session,
    settings: Settings,
    conversation_id: str,
    user_id: str,
    file: UploadFile,
) -> ConversationOut:
    """Admin-only upload of a group avatar image."""
    conv, _ = _require_group_admin(db, conversation_id, user_id)
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_AVATAR_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Group avatar must be PNG, JPEG, WEBP, or GIF.",
        )

    data = await file.read()
    max_avatar_bytes = min(settings.MAX_UPLOAD_BYTES, 5 * 1024 * 1024)
    if len(data) == 0 or len(data) > max_avatar_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Avatar size must be between 1 byte and {max_avatar_bytes} bytes.",
        )

    avatars_dir = Path(settings.UPLOAD_DIR) / "avatars"
    avatars_dir.mkdir(parents=True, exist_ok=True)
    ext = ALLOWED_AVATAR_TYPES[content_type]
    filename = f"group_{conv.id}_{uuid4().hex[:10]}{ext}"
    (avatars_dir / filename).write_bytes(data)

    conv.avatar_url = f"{settings.API_V1_PREFIX}/auth/avatars/{filename}"
    db.commit()

    loaded = _load_conversation_with_members(db, conversation_id)
    return _serialize_conversation(db, settings, loaded, user_id)


def add_group_members(
    db: Session,
    settings: Settings,
    conversation_id: str,
    actor_id: str,
    user_ids: list[str],
) -> ConversationOut:
    """Admin-only add members to a group conversation."""
    conv, _ = _require_group_admin(db, conversation_id, actor_id)
    unique_ids = list(dict.fromkeys(user_ids))

    users = list(db.scalars(select(User).where(User.id.in_(unique_ids))).all())
    if len(users) != len(unique_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="One or more users do not exist.",
        )

    existing_ids = set(
        db.scalars(
            select(ConversationMember.user_id).where(
                ConversationMember.conversation_id == conversation_id
            )
        ).all()
    )

    added_names: list[str] = []
    for u in users:
        if u.id not in existing_ids:
            db.add(
                ConversationMember(
                    conversation_id=conversation_id,
                    user_id=u.id,
                    role="member",
                )
            )
            added_names.append(u.display_name)

    if added_names:
        now = utc_now()
        conv.last_message_at = now
        db.add(
            Message(
                conversation_id=conversation_id,
                sender_id=None,
                message_type="system",
                content=f"Added {', '.join(added_names)} to the group",
                created_at=now,
            )
        )

    db.commit()
    loaded = _load_conversation_with_members(db, conversation_id)
    return _serialize_conversation(db, settings, loaded, actor_id)


def update_group_member_role(
    db: Session,
    settings: Settings,
    conversation_id: str,
    actor_id: str,
    target_user_id: str,
    new_role: str,
) -> ConversationOut:
    """Admin-only promote/demote a group member."""
    _require_group_admin(db, conversation_id, actor_id)

    target = db.scalar(
        select(ConversationMember).where(
            and_(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == target_user_id,
            )
        )
    )
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target user is not a member of this group.",
        )

    if target.role == "admin" and new_role == "member":
        admin_count = db.scalar(
            select(func.count(ConversationMember.id)).where(
                and_(
                    ConversationMember.conversation_id == conversation_id,
                    ConversationMember.role == "admin",
                )
            )
        ) or 0
        if admin_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot demote the last administrator of the group.",
            )

    target.role = new_role
    db.commit()
    loaded = _load_conversation_with_members(db, conversation_id)
    return _serialize_conversation(db, settings, loaded, actor_id)


def remove_group_member(
    db: Session,
    settings: Settings,
    conversation_id: str,
    actor_id: str,
    target_user_id: str,
) -> tuple[ConversationOut | None, list[str]]:
    """
    Remove a member from a group (admin action) or leave group (self action).

    Returns (updated_conversation_for_actor_or_none_if_left, remaining_member_ids).
    """
    conv, actor_member = require_conversation_member(
        db, conversation_id, actor_id
    )
    if conv.type != "group":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Members cannot be removed from a direct conversation.",
        )

    is_self_leave = actor_id == target_user_id
    if not is_self_leave and actor_member.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only group administrators can remove other members.",
        )

    target_member = db.scalar(
        select(ConversationMember)
        .options(joinedload(ConversationMember.user))
        .where(
            and_(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == target_user_id,
            )
        )
    )
    if target_member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this group.",
        )

    all_members = list(
        db.scalars(
            select(ConversationMember).where(
                ConversationMember.conversation_id == conversation_id
            )
        ).all()
    )
    other_members = [m for m in all_members if m.user_id != target_user_id]
    if target_member.role == "admin" and other_members:
        remaining_admins = [m for m in other_members if m.role == "admin"]
        if not remaining_admins:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Promote another member to admin before removing the last admin.",
            )

    removed_name = target_member.user.display_name
    db.delete(target_member)

    now = utc_now()
    conv.last_message_at = now
    db.add(
        Message(
            conversation_id=conversation_id,
            sender_id=None,
            message_type="system",
            content=(
                f"{removed_name} left the group"
                if is_self_leave
                else f"{removed_name} was removed from the group"
            ),
            created_at=now,
        )
    )
    db.commit()

    remaining_ids = [m.user_id for m in other_members]
    if is_self_leave:
        return None, remaining_ids

    loaded = _load_conversation_with_members(db, conversation_id)
    return _serialize_conversation(db, settings, loaded, actor_id), remaining_ids


def _format_duration_label(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} second" if seconds == 1 else f"{seconds} seconds"
    if seconds < 3600:
        mins = seconds // 60
        return f"{mins} minute" if mins == 1 else f"{mins} minutes"
    if seconds < 86400:
        hrs = seconds // 3600
        return f"{hrs} hour" if hrs == 1 else f"{hrs} hours"
    if seconds < 604800:
        days = seconds // 86400
        return f"{days} day" if days == 1 else f"{days} days"
    weeks = seconds // 604800
    return f"{weeks} week" if weeks == 1 else f"{weeks} weeks"


def set_disappearing_timer(
    db: Session,
    settings: Settings,
    conversation_id: str,
    user_id: str,
    timer_seconds: int | None,
):
    """Set or disable disappearing messages timer for a conversation (admin-only for groups)."""
    conv, member = require_conversation_member(db, conversation_id, user_id)
    if conv.type == "group" and member.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only group administrators can configure disappearing messages.",
        )

    conv.disappearing_timer_seconds = timer_seconds
    now = utc_now()
    conv.last_message_at = now

    actor = db.get(User, user_id)
    actor_name = actor.display_name if actor else "Someone"
    if timer_seconds:
        label = _format_duration_label(timer_seconds)
        notice = f"{actor_name} set disappearing messages timer to {label}."
    else:
        notice = f"{actor_name} turned off disappearing messages."

    sys_msg = Message(
        conversation_id=conversation_id,
        sender_id=None,
        message_type="system",
        content=notice,
        created_at=now,
        expires_at=None,
    )
    db.add(sys_msg)
    db.commit()

    loaded_conv = _load_conversation_with_members(db, conversation_id)
    loaded_msg = _load_message_graph(db, sys_msg.id)
    return (
        _serialize_conversation(db, settings, loaded_conv, user_id),
        serialize_message(loaded_msg, user_id, settings.API_V1_PREFIX),
    )
