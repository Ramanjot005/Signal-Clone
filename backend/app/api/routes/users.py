from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.user import UserOut
from app.services import contact_service

router = APIRouter(prefix="/users", tags=["users"])


@router.get(
    "/search",
    response_model=list[UserOut],
    summary="Search registered users by username, phone number, or display name",
)
def search_users(
    q: str = Query(min_length=1, max_length=64),
    limit: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    users = contact_service.search_users(db, current_user.id, q, limit=limit)
    return [UserOut.model_validate(user) for user in users]
