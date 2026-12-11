from fastapi import HTTPException, status
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models.contact import Contact
from app.models.user import User
from app.schemas.auth import normalize_identifier
from app.schemas.contact import ContactCreateIn, ContactUpdateIn


def search_users(
    db: Session, current_user_id: str, query: str, limit: int = 20
) -> list[User]:
    """Search registered users by username, phone number, or display name."""
    cleaned = query.strip()
    if not cleaned:
        return []

    pattern = f"%{cleaned}%"
    stmt = (
        select(User)
        .where(
            and_(
                User.id != current_user_id,
                or_(
                    User.username.ilike(pattern),
                    User.phone_number.ilike(pattern),
                    User.display_name.ilike(pattern),
                ),
            )
        )
        .order_by(User.display_name.asc())
        .limit(limit)
    )
    return list(db.scalars(stmt).all())


def list_contacts(db: Session, current_user_id: str) -> list[Contact]:
    """List contacts owned by the current user with user profile & presence."""
    stmt = (
        select(Contact)
        .options(joinedload(Contact.contact_user))
        .where(Contact.owner_id == current_user_id)
        .order_by(Contact.created_at.desc())
    )
    return list(db.scalars(stmt).all())


def add_contact(
    db: Session, current_user_id: str, payload: ContactCreateIn
) -> Contact:
    """Add another registered user to the current user's contacts."""
    target_user: User | None = None

    if payload.contact_user_id:
        target_user = db.get(User, payload.contact_user_id)
    elif payload.identifier:
        normalized = normalize_identifier(payload.identifier)
        target_user = db.scalar(
            select(User).where(
                or_(
                    User.username == normalized,
                    User.phone_number == normalized,
                )
            )
        )

    if target_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target user not found.",
        )

    if target_user.id == current_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot add yourself as a contact.",
        )

    existing = db.scalar(
        select(Contact).where(
            and_(
                Contact.owner_id == current_user_id,
                Contact.contact_user_id == target_user.id,
            )
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User is already in your contacts.",
        )

    contact = Contact(
        owner_id=current_user_id,
        contact_user_id=target_user.id,
        nickname=payload.nickname.strip() if payload.nickname else None,
    )
    db.add(contact)
    db.commit()

    return _get_owned_contact(db, current_user_id, contact.id)


def update_contact(
    db: Session,
    current_user_id: str,
    contact_id: str,
    payload: ContactUpdateIn,
) -> Contact:
    """Update nickname or block flag for an owned contact."""
    contact = _get_owned_contact(db, current_user_id, contact_id)

    if payload.nickname is not None:
        contact.nickname = payload.nickname.strip() or None
    if payload.is_blocked is not None:
        contact.is_blocked = payload.is_blocked

    db.commit()
    db.refresh(contact)
    return _get_owned_contact(db, current_user_id, contact.id)


def delete_contact(
    db: Session, current_user_id: str, contact_id: str
) -> None:
    """Remove an owned contact."""
    contact = _get_owned_contact(db, current_user_id, contact_id)
    db.delete(contact)
    db.commit()


def _get_owned_contact(
    db: Session, current_user_id: str, contact_id: str
) -> Contact:
    stmt = (
        select(Contact)
        .options(joinedload(Contact.contact_user))
        .where(Contact.id == contact_id)
    )
    contact = db.scalar(stmt)
    if contact is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contact not found.",
        )
    if contact.owner_id != current_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to modify this contact.",
        )
    return contact
