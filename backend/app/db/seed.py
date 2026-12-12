from collections.abc import Callable
from datetime import timedelta
import logging
from pathlib import Path
import struct
import zlib

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import hash_password
from app.db.base import ensure_utc, utc_now
from app.db.session import SessionLocal
from app.models import (
    Contact,
    Conversation,
    ConversationMember,
    Message,
    MessageReceipt,
    Reaction,
    User,
)

logger = logging.getLogger(__name__)

DEMO_USERS = [
    {
        "username": "alice",
        "phone_number": "+15550101",
        "display_name": "Alice Chen",
        "about": "Building private messengers",
        "is_online": True,
        "rgb": (44, 107, 237),
    },
    {
        "username": "bob",
        "phone_number": "+15550102",
        "display_name": "Bob Martinez",
        "about": "Available on Signal",
        "is_online": True,
        "rgb": (16, 185, 129),
    },
    {
        "username": "charlie",
        "phone_number": "+15550103",
        "display_name": "Charlie Patel",
        "about": "Security & Systems",
        "is_online": False,
        "rgb": (139, 92, 246),
    },
    {
        "username": "diana",
        "phone_number": "+15550104",
        "display_name": "Diana Brooks",
        "about": "Design Systems Lead",
        "is_online": False,
        "rgb": (245, 158, 11),
    },
    {
        "username": "evan",
        "phone_number": "+15550105",
        "display_name": "Evan Wright",
        "about": "QA & Reliability",
        "is_online": False,
        "rgb": (236, 72, 153),
    },
]

DEMO_PASSWORD = "SignalDemo123!"


def _build_solid_png(rgb: tuple[int, int, int], size: int = 32) -> bytes:
    """Create a valid solid-color RGBA PNG without external image libraries."""
    r, g, b = rgb
    row = b"\x00" + bytes([r, g, b, 255]) * size
    raw = row * size

    def _chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", zlib.compress(raw))
        + _chunk(b"IEND", b"")
    )


def _ensure_seed_avatar(
    settings: Settings, username: str, rgb: tuple[int, int, int]
) -> str:
    avatars_dir = Path(settings.UPLOAD_DIR) / "avatars"
    avatars_dir.mkdir(parents=True, exist_ok=True)
    filename = f"seed_{username}.png"
    target = avatars_dir / filename
    if not target.exists():
        target.write_bytes(_build_solid_png(rgb))
    return f"{settings.API_V1_PREFIX}/auth/avatars/{filename}"


def _get_or_create_user(
    db: Session,
    settings: Settings,
    spec: dict,
    get_password_hash: Callable[[], str],
) -> User:
    avatar_url = _ensure_seed_avatar(settings, spec["username"], spec["rgb"])
    user = db.scalar(select(User).where(User.username == spec["username"]))
    if user is not None:
        if user.avatar_url is None:
            user.avatar_url = avatar_url
        return user

    phone_taken = db.scalar(
        select(User.id).where(User.phone_number == spec["phone_number"])
    )
    phone_number = None if phone_taken is not None else spec["phone_number"]

    user = User(
        username=spec["username"],
        phone_number=phone_number,
        password_hash=get_password_hash(),
        display_name=spec["display_name"],
        avatar_url=avatar_url,
        about=spec["about"],
        is_verified=True,
        is_online=spec["is_online"],
        last_seen_at=utc_now() - timedelta(minutes=12),
    )
    db.add(user)
    db.flush()
    return user


def _ensure_contact(
    db: Session, owner_id: str, contact_user_id: str, nickname: str | None = None
) -> None:
    existing = db.scalar(
        select(Contact).where(
            and_(
                Contact.owner_id == owner_id,
                Contact.contact_user_id == contact_user_id,
            )
        )
    )
    if existing is None:
        db.add(
            Contact(
                owner_id=owner_id,
                contact_user_id=contact_user_id,
                nickname=nickname,
            )
        )


def _ensure_member(
    db: Session, conversation_id: str, user_id: str, role: str = "member"
) -> None:
    existing = db.scalar(
        select(ConversationMember).where(
            and_(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == user_id,
            )
        )
    )
    if existing is None:
        db.add(
            ConversationMember(
                conversation_id=conversation_id,
                user_id=user_id,
                role=role,
            )
        )


def _ensure_message(
    db: Session,
    *,
    conversation: Conversation,
    sender: User,
    client_msg_id: str,
    content: str,
    created_at,
    recipients: list[tuple[User, str]],
) -> Message:
    existing = db.scalar(
        select(Message).where(
            and_(
                Message.sender_id == sender.id,
                Message.client_msg_id == client_msg_id,
            )
        )
    )
    if existing is not None:
        return existing

    msg = Message(
        conversation_id=conversation.id,
        sender_id=sender.id,
        client_msg_id=client_msg_id,
        message_type="text",
        content=content,
        created_at=created_at,
    )
    db.add(msg)
    db.flush()

    for recipient, receipt_status in recipients:
        delivered_at = created_at if receipt_status in {"delivered", "read"} else None
        read_at = created_at if receipt_status == "read" else None
        db.add(
            MessageReceipt(
                message_id=msg.id,
                user_id=recipient.id,
                status=receipt_status,
                delivered_at=delivered_at,
                read_at=read_at,
            )
        )

    if (
        conversation.last_message_at is None
        or ensure_utc(conversation.last_message_at) < ensure_utc(created_at)
    ):
        conversation.last_message_at = created_at

    return msg


def _ensure_reaction(
    db: Session, message_id: str, user_id: str, emoji: str
) -> None:
    existing = db.scalar(
        select(Reaction).where(
            and_(
                Reaction.message_id == message_id,
                Reaction.user_id == user_id,
                Reaction.emoji == emoji,
            )
        )
    )
    if existing is None:
        db.add(Reaction(message_id=message_id, user_id=user_id, emoji=emoji))


def seed_database(
    db: Session, settings: Settings | None = None
) -> dict[str, int]:
    """Idempotently populate 5 demo users, avatars, contacts, chats, and messages."""
    active_settings = settings or get_settings()
    cached_hash: str | None = None

    def _get_shared_hash() -> str:
        nonlocal cached_hash
        if cached_hash is None:
            cached_hash = hash_password(DEMO_PASSWORD)
        return cached_hash

    users = {
        spec["username"]: _get_or_create_user(
            db, active_settings, spec, _get_shared_hash
        )
        for spec in DEMO_USERS
    }
    alice = users["alice"]
    bob = users["bob"]
    charlie = users["charlie"]
    diana = users["diana"]
    evan = users["evan"]

    # Contacts
    _ensure_contact(db, alice.id, bob.id, "Bob (Eng)")
    _ensure_contact(db, alice.id, charlie.id)
    _ensure_contact(db, alice.id, diana.id)
    _ensure_contact(db, alice.id, evan.id)
    _ensure_contact(db, bob.id, alice.id)
    _ensure_contact(db, bob.id, charlie.id)
    _ensure_contact(db, bob.id, evan.id)
    _ensure_contact(db, charlie.id, alice.id)
    _ensure_contact(db, diana.id, alice.id)
    _ensure_contact(db, evan.id, alice.id)

    now = utc_now()

    # 1:1 Direct conversation: Alice <-> Bob
    ab_key = Conversation.make_direct_key(alice.id, bob.id)
    dm_ab = db.scalar(
        select(Conversation).where(Conversation.direct_key == ab_key)
    )
    if dm_ab is None:
        dm_ab = Conversation(type="direct", direct_key=ab_key, created_by=alice.id)
        db.add(dm_ab)
        db.flush()

    _ensure_member(db, dm_ab.id, alice.id, "member")
    _ensure_member(db, dm_ab.id, bob.id, "member")

    m1 = _ensure_message(
        db,
        conversation=dm_ab,
        sender=alice,
        client_msg_id="seed-ab-1",
        content="Hey Bob! Did you test the WebSocket ticket handshake?",
        created_at=now - timedelta(minutes=35),
        recipients=[(bob, "read")],
    )
    _ensure_message(
        db,
        conversation=dm_ab,
        sender=bob,
        client_msg_id="seed-ab-2",
        content="Yes! Single-use WS tickets and SQLite WAL mode are working cleanly.",
        created_at=now - timedelta(minutes=32),
        recipients=[(alice, "read")],
    )
    _ensure_message(
        db,
        conversation=dm_ab,
        sender=alice,
        client_msg_id="seed-ab-3",
        content="Awesome. Let's review the Signal Desktop group drawer next.",
        created_at=now - timedelta(minutes=28),
        recipients=[(bob, "delivered")],
    )
    _ensure_reaction(db, m1.id, bob.id, "👍")

    # 1:1 Direct conversation: Alice <-> Charlie
    ac_key = Conversation.make_direct_key(alice.id, charlie.id)
    dm_ac = db.scalar(
        select(Conversation).where(Conversation.direct_key == ac_key)
    )
    if dm_ac is None:
        dm_ac = Conversation(type="direct", direct_key=ac_key, created_by=alice.id)
        db.add(dm_ac)
        db.flush()

    _ensure_member(db, dm_ac.id, alice.id, "member")
    _ensure_member(db, dm_ac.id, charlie.id, "member")
    _ensure_message(
        db,
        conversation=dm_ac,
        sender=charlie,
        client_msg_id="seed-ac-1",
        content="Hey Alice, let me know when the security review checklist is ready.",
        created_at=now - timedelta(hours=2),
        recipients=[(alice, "delivered")],
    )

    # 1:1 Direct conversation: Bob <-> Evan
    be_key = Conversation.make_direct_key(bob.id, evan.id)
    dm_be = db.scalar(
        select(Conversation).where(Conversation.direct_key == be_key)
    )
    if dm_be is None:
        dm_be = Conversation(type="direct", direct_key=be_key, created_by=bob.id)
        db.add(dm_be)
        db.flush()

    _ensure_member(db, dm_be.id, bob.id, "member")
    _ensure_member(db, dm_be.id, evan.id, "member")
    _ensure_message(
        db,
        conversation=dm_be,
        sender=evan,
        client_msg_id="seed-be-1",
        content="Running two-browser WebSocket delivery checks this afternoon.",
        created_at=now - timedelta(minutes=45),
        recipients=[(bob, "sent")],
    )

    # Group conversation: Signal Core Team
    group_conv = db.scalar(
        select(Conversation).where(
            and_(
                Conversation.type == "group",
                Conversation.name == "Signal Core Team",
                Conversation.created_by == alice.id,
            )
        )
    )
    if group_conv is None:
        group_conv = Conversation(
            type="group",
            name="Signal Core Team",
            description="Architecture, UI/UX, and real-time sync coordination.",
            created_by=alice.id,
        )
        db.add(group_conv)
        db.flush()

    _ensure_member(db, group_conv.id, alice.id, "admin")
    _ensure_member(db, group_conv.id, bob.id, "member")
    _ensure_member(db, group_conv.id, charlie.id, "member")
    _ensure_member(db, group_conv.id, diana.id, "member")
    _ensure_member(db, group_conv.id, evan.id, "member")

    gm1 = _ensure_message(
        db,
        conversation=group_conv,
        sender=alice,
        client_msg_id="seed-grp-1",
        content="Welcome to Signal Core Team! Let's keep all sprint updates here.",
        created_at=now - timedelta(minutes=20),
        recipients=[
            (bob, "read"),
            (charlie, "delivered"),
            (diana, "sent"),
            (evan, "sent"),
        ],
    )
    _ensure_message(
        db,
        conversation=group_conv,
        sender=diana,
        client_msg_id="seed-grp-2",
        content="Dark and light theme tokens match Signal Desktop closely.",
        created_at=now - timedelta(minutes=15),
        recipients=[
            (alice, "read"),
            (bob, "delivered"),
            (charlie, "sent"),
            (evan, "sent"),
        ],
    )
    _ensure_reaction(db, gm1.id, diana.id, "🔥")

    db.commit()
    return {
        "users": db.query(User).count(),
        "contacts": db.query(Contact).count(),
        "conversations": db.query(Conversation).count(),
        "messages": db.query(Message).count(),
    }


def main() -> None:
    """CLI entry point to seed the configured database."""
    db = SessionLocal()
    try:
        counts = seed_database(db)
        logger.info(
            "Seed complete: users=%d contacts=%d conversations=%d messages=%d",
            counts["users"],
            counts["contacts"],
            counts["conversations"],
            counts["messages"],
        )
        print(f"Seed complete: {counts}")
    except Exception as exc:
        db.rollback()
        logger.error("Demo database seed failed (%s).", type(exc).__name__)
        raise RuntimeError(
            "Demo database seed failed. Ensure database migrations are applied."
        ) from None
    finally:
        db.close()


if __name__ == "__main__":
    main()
