from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import (
    AuthOut,
    LoginIn,
    OtpRequestIn,
    OtpRequestOut,
    OtpVerifyIn,
    OtpVerifyOut,
    RegisterIn,
    WsTicketOut,
)
from app.schemas.user import UserOut, UserProfileUpdateIn
from app.services import auth_service
from app.ws.manager import ws_manager

router = APIRouter(prefix="/auth", tags=["auth"])


def _set_auth_cookie(
    response: Response, settings: Settings, access_token: str
) -> None:
    response.set_cookie(
        key=settings.AUTH_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=settings.AUTH_COOKIE_SECURE,
        samesite=settings.AUTH_COOKIE_SAMESITE,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )


@router.post(
    "/otp/request",
    response_model=OtpRequestOut,
    status_code=status.HTTP_201_CREATED,
    summary="Request a mock OTP verification code",
)
def request_otp(
    payload: OtpRequestIn,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OtpRequestOut:
    return auth_service.request_otp(db, settings, payload)


@router.post(
    "/otp/verify",
    response_model=OtpVerifyOut,
    summary="Verify a mock OTP code",
)
def verify_otp(
    payload: OtpVerifyIn,
    db: Session = Depends(get_db),
) -> OtpVerifyOut:
    return auth_service.verify_otp(db, payload)


@router.post(
    "/register",
    response_model=AuthOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new verified user account",
)
def register(
    payload: RegisterIn,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthOut:
    user, access_token = auth_service.register_user(db, payload)
    _set_auth_cookie(response, settings, access_token)
    return AuthOut(user=UserOut.model_validate(user), access_token=access_token)


@router.post(
    "/login",
    response_model=AuthOut,
    summary="Authenticate with username or phone number",
)
def login(
    payload: LoginIn,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthOut:
    user, access_token = auth_service.authenticate_user(db, payload)
    _set_auth_cookie(response, settings, access_token)
    return AuthOut(user=UserOut.model_validate(user), access_token=access_token)


@router.post(
    "/logout",
    status_code=status.HTTP_200_OK,
    summary="Clear session cookie, invalidate token, and mark user offline",
)
async def logout(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    auth_service.logout_user(db, current_user)
    await ws_manager.disconnect_user(current_user.id)
    response.delete_cookie(
        key=settings.AUTH_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=settings.AUTH_COOKIE_SECURE,
        samesite=settings.AUTH_COOKIE_SAMESITE,
    )
    return {"detail": "Logged out successfully."}


@router.get(
    "/me",
    response_model=UserOut,
    summary="Get the currently authenticated user's profile",
)
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current_user)


@router.patch(
    "/me",
    response_model=UserOut,
    summary="Update current user's display name, bio, or avatar URL",
)
def update_me(
    payload: UserProfileUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    updated = auth_service.update_user_profile(db, current_user, payload)
    return UserOut.model_validate(updated)


@router.post(
    "/me/avatar",
    response_model=UserOut,
    summary="Upload a profile avatar image",
)
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UserOut:
    updated = await auth_service.save_user_avatar(db, settings, current_user, file)
    return UserOut.model_validate(updated)


@router.get(
    "/avatars/{filename}",
    summary="Serve a user's uploaded avatar image",
)
def get_avatar(
    filename: str,
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    if Path(filename).name != filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid avatar filename.",
        )
    avatars_dir = (Path(settings.UPLOAD_DIR) / "avatars").resolve()
    target = (avatars_dir / filename).resolve()
    if not target.is_relative_to(avatars_dir) or not target.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Avatar not found.",
        )
    return FileResponse(target)


@router.post(
    "/ws-ticket",
    response_model=WsTicketOut,
    summary="Issue a short-lived, single-use WebSocket authentication ticket",
)
def create_ws_ticket(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> WsTicketOut:
    return auth_service.issue_ws_ticket(db, settings, current_user)
