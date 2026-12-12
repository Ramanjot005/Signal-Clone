from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import and_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.db.base import ensure_utc, utc_now
from app.models.conversation import ConversationMember
from app.models.message import Attachment, Message
from app.schemas.message import AttachmentOut

ALLOWED_MIME_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "application/json": ".json",
    "application/zip": ".zip",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
    "audio/webm": ".webm",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
}

BLOCKED_EXTENSIONS = {
    ".exe",
    ".bat",
    ".cmd",
    ".ps1",
    ".sh",
    ".msi",
    ".vbs",
    ".dll",
    ".scr",
}


def serialize_attachment(attachment: Attachment, api_prefix: str) -> AttachmentOut:
    """Convert an Attachment ORM row into an AttachmentOut schema."""
    return AttachmentOut(
        id=attachment.id,
        file_name=attachment.file_name,
        mime_type=attachment.mime_type,
        file_size=attachment.file_size,
        url=f"{api_prefix}/attachments/{attachment.id}",
        created_at=attachment.created_at,
    )


async def upload_attachment(
    db: Session,
    settings: Settings,
    uploader_id: str,
    file: UploadFile,
) -> AttachmentOut:
    """Validate, store on disk, and record metadata for a message attachment."""
    raw_name = Path(file.filename or "attachment").name
    ext = Path(raw_name).suffix.lower()
    if ext in BLOCKED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Executable file types are not permitted.",
        )

    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported attachment type '{content_type or 'unknown'}'.",
        )

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Attachment file cannot be empty.",
        )
    if len(data) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Attachment exceeds maximum allowed size of {settings.MAX_UPLOAD_BYTES} bytes.",
        )

    attachments_dir = (Path(settings.UPLOAD_DIR) / "attachments").resolve()
    attachments_dir.mkdir(parents=True, exist_ok=True)

    safe_ext = ALLOWED_MIME_TYPES[content_type]
    stored_name = f"{uuid4().hex}{safe_ext}"
    target_path = (attachments_dir / stored_name).resolve()
    target_path.write_bytes(data)

    row = Attachment(
        uploader_id=uploader_id,
        file_name=raw_name[:255],
        mime_type=content_type,
        file_size=len(data),
        storage_path=f"attachments/{stored_name}",
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    return serialize_attachment(row, settings.API_V1_PREFIX)


def get_authorized_attachment_path(
    db: Session,
    settings: Settings,
    attachment_id: str,
    user_id: str,
) -> tuple[Attachment, Path]:
    """Ensure the requesting user is authorized to download the attachment."""
    attachment = db.scalar(
        select(Attachment)
        .options(joinedload(Attachment.message))
        .where(Attachment.id == attachment_id)
    )
    if attachment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment not found.",
        )

    if attachment.message_id is None:
        if attachment.uploader_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this attachment.",
            )
    else:
        message: Message | None = attachment.message
        if message is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Parent message not found.",
            )
        if message.is_deleted or (
            message.expires_at is not None and ensure_utc(message.expires_at) <= utc_now()
        ):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Attachment is no longer available.",
            )
        member = db.scalar(
            select(ConversationMember).where(
                and_(
                    ConversationMember.conversation_id == message.conversation_id,
                    ConversationMember.user_id == user_id,
                )
            )
        )
        if member is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not a member of this conversation.",
            )

    uploads_root = Path(settings.UPLOAD_DIR).resolve()
    file_path = (uploads_root / attachment.storage_path).resolve()
    if not file_path.is_relative_to(uploads_root) or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment file missing on server.",
        )
    return attachment, file_path
