from fastapi import APIRouter, Depends, File, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.message import AttachmentOut
from app.services import attachment_service

router = APIRouter(prefix="/attachments", tags=["attachments"])


@router.post(
    "",
    response_model=AttachmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload an attachment file with type and size validation",
)
async def upload_attachment(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AttachmentOut:
    return await attachment_service.upload_attachment(
        db, settings, current_user.id, file
    )


@router.get(
    "/{attachment_id}",
    summary="Download or preview an attachment (authorized members only)",
)
def download_attachment(
    attachment_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    attachment, file_path = attachment_service.get_authorized_attachment_path(
        db, settings, attachment_id, current_user.id
    )
    return FileResponse(
        path=file_path,
        media_type=attachment.mime_type,
        filename=attachment.file_name,
    )
