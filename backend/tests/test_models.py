import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Attachment,
    Contact,
    Conversation,
    ConversationMember,
    Message,
    MessageReceipt,
    Reaction,
    User,
)


def _create_user(
    db: Session,
    *,
    username: str | None = None,
    phone_number: str | None = None,
    display_name: str = "Test User",
) -> User:
    user = User(
        username=username,
        phone_number=phone_number,
        password_hash="hashed-password-placeholder",
        display_name=display_name,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_sqlite_foreign_keys_enabled(db_session: Session) -> None:
    result = db_session.execute(text("PRAGMA foreign_keys;")).scalar_one()
    assert result == 1


def test_user_requires_username_or_phone(db_session: Session) -> None:
    invalid = User(
        username=None,
        phone_number=None,
        password_hash="hash",
        display_name="Invalid",
    )
    db_session.add(invalid)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_contact_unique_and_no_self_contact(db_session: Session) -> None:
    alice = _create_user(db_session, username="alice", display_name="Alice")
    bob = _create_user(db_session, phone_number="+15550002", display_name="Bob")

    self_contact = Contact(owner_id=alice.id, contact_user_id=alice.id)
    db_session.add(self_contact)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    c1 = Contact(owner_id=alice.id, contact_user_id=bob.id, nickname="Bobby")
    db_session.add(c1)
    db_session.commit()

    duplicate = Contact(owner_id=alice.id, contact_user_id=bob.id)
    db_session.add(duplicate)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_direct_conversation_cannot_be_duplicated(db_session: Session) -> None:
    alice = _create_user(db_session, username="alice", display_name="Alice")
    bob = _create_user(db_session, username="bob", display_name="Bob")

    key_ab = Conversation.make_direct_key(alice.id, bob.id)
    key_ba = Conversation.make_direct_key(bob.id, alice.id)
    assert key_ab == key_ba

    conv1 = Conversation(type="direct", direct_key=key_ab, created_by=alice.id)
    db_session.add(conv1)
    db_session.commit()

    conv2 = Conversation(type="direct", direct_key=key_ba, created_by=bob.id)
    db_session.add(conv2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_message_graph_relationships_and_deduplication(db_session: Session) -> None:
    alice = _create_user(db_session, username="alice", display_name="Alice")
    bob = _create_user(db_session, username="bob", display_name="Bob")

    conv = Conversation(
        type="group",
        name="Engineering",
        created_by=alice.id,
    )
    db_session.add(conv)
    db_session.flush()

    db_session.add_all(
        [
            ConversationMember(conversation_id=conv.id, user_id=alice.id, role="admin"),
            ConversationMember(conversation_id=conv.id, user_id=bob.id, role="member"),
        ]
    )

    msg = Message(
        conversation_id=conv.id,
        sender_id=alice.id,
        client_msg_id="client-123",
        content="Hello Signal!",
    )
    db_session.add(msg)
    db_session.flush()

    receipt = MessageReceipt(message_id=msg.id, user_id=bob.id, status="delivered")
    attachment = Attachment(
        message_id=msg.id,
        uploader_id=alice.id,
        file_name="spec.png",
        mime_type="image/png",
        file_size=1024,
        storage_path="uploads/spec.png",
    )
    reaction = Reaction(message_id=msg.id, user_id=bob.id, emoji="👍")
    db_session.add_all([receipt, attachment, reaction])
    db_session.commit()

    db_session.refresh(msg)
    assert msg.conversation.name == "Engineering"
    assert len(msg.receipts) == 1
    assert len(msg.attachments) == 1
    assert len(msg.reactions) == 1

    # Duplicate client_msg_id for the same sender should be rejected
    dup_msg = Message(
        conversation_id=conv.id,
        sender_id=alice.id,
        client_msg_id="client-123",
        content="Hello Signal!",
    )
    db_session.add(dup_msg)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Cascade delete conversation removes messages, receipts, attachments, reactions
    db_session.delete(conv)
    db_session.commit()
    assert db_session.query(Message).count() == 0
    assert db_session.query(MessageReceipt).count() == 0
    assert db_session.query(Attachment).count() == 0
    assert db_session.query(Reaction).count() == 0
