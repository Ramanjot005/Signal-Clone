from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import and_, desc, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import (
    TokenValidationError,
    create_access_token,
    create_verification_token,
    decode_token,
    generate_otp_code,
    generate_ws_ticket,
    hash_password,
    hash_secret_value,
    verify_password,
    verify_secret_value,
)
from app.db.base import ensure_utc, utc_now
from app.models.user import OtpChallenge, User, WebSocketTicket
from app.schemas.auth import (
    LoginIn,
    OtpRequestIn,
    OtpRequestOut,
    OtpVerifyIn,
    OtpVerifyOut,
    RegisterIn,
    WsTicketOut,
)
from app.schemas.user import UserProfileUpdateIn

ALLOWED_AVATAR_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


def request_otp(
    db: Session, settings: Settings, payload: OtpRequestIn
) -> OtpRequestOut:
    """Create a time-limited mock OTP challenge for registration verification."""
    if payload.purpose == "register":
        existing_user = db.scalar(
            select(User.id).where(
                or_(
                    User.phone_number == payload.identifier,
                    User.username == payload.identifier,
                )
            )
        )
        if existing_user is not None:
            detail = (
                "Phone number is already registered."
                if payload.identifier.startswith("+")
                else "Username is already taken."
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=detail,
            )

    now = utc_now()
    if settings.OTP_RESEND_COOLDOWN_SECONDS > 0:
        latest = db.scalar(
            select(OtpChallenge)
            .where(
                and_(
                    OtpChallenge.identifier == payload.identifier,
                    OtpChallenge.purpose == payload.purpose,
                )
            )
            .order_by(desc(OtpChallenge.created_at))
        )
        if latest is not None:
            elapsed = (now - ensure_utc(latest.created_at)).total_seconds()
            if elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS:
                retry_after = max(
                    1, int(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed)
                )
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Please wait {retry_after} seconds before requesting a new OTP.",
                    headers={"Retry-After": str(retry_after)},
                )

    window_start = now - timedelta(seconds=settings.OTP_RATE_LIMIT_WINDOW_SECONDS)
    recent_count = (
        db.scalar(
            select(func.count(OtpChallenge.id)).where(
                and_(
                    OtpChallenge.identifier == payload.identifier,
                    OtpChallenge.purpose == payload.purpose,
                    OtpChallenge.created_at >= window_start,
                )
            )
        )
        or 0
    )
    if recent_count >= settings.OTP_RATE_LIMIT_MAX_REQUESTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many OTP requests for this identifier. Please try again later.",
            headers={"Retry-After": "60"},
        )

    # Invalidate older unverified challenges for this identifier before issuing a new one
    db.execute(
        update(OtpChallenge)
        .where(
            and_(
                OtpChallenge.identifier == payload.identifier,
                OtpChallenge.purpose == payload.purpose,
                OtpChallenge.verified_at.is_(None),
            )
        )
        .values(expires_at=now)
        .execution_options(synchronize_session=False)
    )

    raw_code = generate_otp_code()
    expires_at = now + timedelta(seconds=settings.OTP_EXPIRE_SECONDS)

    challenge = OtpChallenge(
        identifier=payload.identifier,
        purpose=payload.purpose,
        code_hash=hash_secret_value(raw_code),
        attempts=0,
        max_attempts=settings.OTP_MAX_ATTEMPTS,
        expires_at=expires_at,
    )
    db.add(challenge)
    db.commit()
    db.refresh(challenge)

    show_mock = settings.APP_ENV != "production" or settings.MOCK_OTP_ENABLED
    return OtpRequestOut(
        challenge_id=challenge.id,
        identifier=challenge.identifier,
        expires_in_seconds=settings.OTP_EXPIRE_SECONDS,
        max_attempts=challenge.max_attempts,
        resend_cooldown_seconds=settings.OTP_RESEND_COOLDOWN_SECONDS,
        mock_otp=raw_code if show_mock else None,
    )


def verify_otp(db: Session, payload: OtpVerifyIn) -> OtpVerifyOut:
    """Validate an OTP code, enforcing expiration and max verification attempts."""
    challenge = db.get(OtpChallenge, payload.challenge_id)
    if challenge is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Verification challenge not found.",
        )

    now = utc_now()
    if ensure_utc(challenge.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP has expired. Please request a new code.",
        )

    if challenge.verified_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP challenge has already been used.",
        )

    if challenge.attempts >= challenge.max_attempts:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Maximum OTP verification attempts exceeded. Request a new code.",
        )

    if not verify_secret_value(payload.code, challenge.code_hash):
        challenge.attempts += 1
        db.commit()
        remaining = max(0, challenge.max_attempts - challenge.attempts)
        if remaining == 0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Maximum OTP verification attempts exceeded. Request a new code.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid OTP code. {remaining} attempt(s) remaining.",
        )

    challenge.verified_at = now
    db.commit()

    verification_token = create_verification_token(
        challenge_id=challenge.id,
        identifier=challenge.identifier,
    )
    return OtpVerifyOut(
        verified=True,
        identifier=challenge.identifier,
        verification_token=verification_token,
    )


def register_user(db: Session, payload: RegisterIn) -> tuple[User, str]:
    """Create a verified user account after validating OTP verification token."""
    try:
        token_payload = decode_token(
            payload.verification_token, expected_type="otp_verified"
        )
    except TokenValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired OTP verification token.",
        ) from exc

    challenge_id = token_payload.get("challenge_id")
    challenge = db.get(OtpChallenge, str(challenge_id)) if challenge_id else None
    if challenge is None or challenge.verified_at is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP verification challenge is invalid or unverified.",
        )

    verified_identifier = str(token_payload["sub"])
    if verified_identifier not in {payload.username, payload.phone_number}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verified identifier does not match registration username or phone.",
        )

    if payload.username:
        existing_username = db.scalar(
            select(User).where(User.username == payload.username)
        )
        if existing_username is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Username is already taken.",
            )

    if payload.phone_number:
        existing_phone = db.scalar(
            select(User).where(User.phone_number == payload.phone_number)
        )
        if existing_phone is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Phone number is already registered.",
            )

    user = User(
        username=payload.username,
        phone_number=payload.phone_number,
        password_hash=hash_password(payload.password),
        display_name=payload.display_name,
        about=payload.about.strip() if payload.about else None,
        avatar_url=payload.avatar_url,
        is_verified=True,
        is_online=True,
        token_version=1,
        last_seen_at=utc_now(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    access_token = create_access_token(user.id, token_version=user.token_version)
    return user, access_token


def authenticate_user(db: Session, payload: LoginIn) -> tuple[User, str]:
    """Authenticate by username or phone number and return user + JWT."""
    user = db.scalar(
        select(User).where(
            or_(
                User.username == payload.identifier,
                User.phone_number == payload.identifier,
            )
        )
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username/phone number or password.",
        )

    user.last_seen_at = utc_now()
    user.is_online = True
    db.commit()
    db.refresh(user)

    access_token = create_access_token(user.id, token_version=user.token_version)
    return user, access_token


def logout_user(db: Session, user: User) -> None:
    """Invalidate active tokens/WS tickets, mark user offline, and record last_seen_at."""
    now = utc_now()
    user.token_version += 1
    user.is_online = False
    user.last_seen_at = now
    db.execute(
        update(WebSocketTicket)
        .where(
            and_(
                WebSocketTicket.user_id == user.id,
                WebSocketTicket.used_at.is_(None),
            )
        )
        .values(used_at=now)
    )
    db.commit()


def update_user_profile(
    db: Session, user: User, payload: UserProfileUpdateIn
) -> User:
    """Update editable profile fields for the authenticated user."""
    if payload.display_name is not None:
        cleaned = payload.display_name.strip()
        if not cleaned:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Display name cannot be blank.",
            )
        user.display_name = cleaned

    if payload.about is not None:
        user.about = payload.about.strip() or None

    if payload.avatar_url is not None:
        user.avatar_url = payload.avatar_url.strip() or None

    db.commit()
    db.refresh(user)
    return user


async def save_user_avatar(
    db: Session, settings: Settings, user: User, file: UploadFile
) -> User:
    """Validate and persist a profile avatar image locally."""
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_AVATAR_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Avatar must be a PNG, JPEG, WEBP, or GIF image.",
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
    filename = f"{user.id}_{uuid4().hex[:12]}{ext}"
    target_path = avatars_dir / filename
    target_path.write_bytes(data)

    user.avatar_url = f"{settings.API_V1_PREFIX}/auth/avatars/{filename}"
    db.commit()
    db.refresh(user)
    return user


def issue_ws_ticket(
    db: Session, settings: Settings, user: User
) -> WsTicketOut:
    """Issue a short-lived, single-use WebSocket authentication ticket."""
    raw_ticket = generate_ws_ticket()
    expires_at = utc_now() + timedelta(seconds=settings.WS_TICKET_EXPIRE_SECONDS)

    ticket_row = WebSocketTicket(
        user_id=user.id,
        ticket_hash=hash_secret_value(raw_ticket),
        expires_at=expires_at,
    )
    db.add(ticket_row)
    db.commit()

    return WsTicketOut(
        ticket=raw_ticket,
        expires_in_seconds=settings.WS_TICKET_EXPIRE_SECONDS,
    )


def consume_ws_ticket(db: Session, raw_ticket: str) -> User | None:
    """Validate and consume a single-use WebSocket ticket, returning its User."""
    digest = hash_secret_value(raw_ticket)
    ticket_row = db.scalar(
        select(WebSocketTicket).where(WebSocketTicket.ticket_hash == digest)
    )
    if ticket_row is None:
        return None

    now = utc_now()
    if ticket_row.used_at is not None or ensure_utc(ticket_row.expires_at) <= now:
        return None

    ticket_row.used_at = now
    db.commit()
    return db.get(User, ticket_row.user_id)
