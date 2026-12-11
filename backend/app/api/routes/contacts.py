from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.contact import Contact
from app.models.user import User
from app.schemas.contact import ContactCreateIn, ContactOut, ContactUpdateIn
from app.schemas.user import UserOut
from app.services import contact_service

router = APIRouter(prefix="/contacts", tags=["contacts"])


def _to_contact_out(contact: Contact) -> ContactOut:
    return ContactOut(
        id=contact.id,
        contact_user_id=contact.contact_user_id,
        nickname=contact.nickname,
        is_blocked=contact.is_blocked,
        created_at=contact.created_at,
        user=UserOut.model_validate(contact.contact_user),
    )


@router.get(
    "",
    response_model=list[ContactOut],
    summary="List the authenticated user's contacts with presence indicators",
)
def list_contacts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ContactOut]:
    contacts = contact_service.list_contacts(db, current_user.id)
    return [_to_contact_out(contact) for contact in contacts]


@router.post(
    "",
    response_model=ContactOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add a registered user to contacts",
)
def create_contact(
    payload: ContactCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ContactOut:
    contact = contact_service.add_contact(db, current_user.id, payload)
    return _to_contact_out(contact)


@router.patch(
    "/{contact_id}",
    response_model=ContactOut,
    summary="Update a contact's nickname or block status",
)
def update_contact(
    contact_id: str,
    payload: ContactUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ContactOut:
    contact = contact_service.update_contact(
        db, current_user.id, contact_id, payload
    )
    return _to_contact_out(contact)


@router.delete(
    "/{contact_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a contact",
)
def delete_contact(
    contact_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    contact_service.delete_contact(db, current_user.id, contact_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
