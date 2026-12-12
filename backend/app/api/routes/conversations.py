from fastapi import APIRouter, Depends, File, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.conversation import (
    ConversationOut,
    DirectConversationCreateIn,
    DisappearingTimerUpdateIn,
    GroupConversationCreateIn,
    GroupConversationUpdateIn,
    GroupMemberRoleUpdateIn,
    GroupMembersAddIn,
)
from app.services import conversation_service
from app.ws.manager import ws_manager

router = APIRouter(prefix="/conversations", tags=["conversations"])


async def _broadcast_conversation_update(conv: ConversationOut) -> None:
    member_ids = [m.user_id for m in conv.members]
    await ws_manager.broadcast_to_users(
        member_ids,
        "conversation.updated",
        {"conversation": conv.model_dump(mode="json")},
    )


@router.get(
    "",
    response_model=list[ConversationOut],
    summary="List conversations for the authenticated user",
)
def list_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[ConversationOut]:
    return conversation_service.list_conversations(db, settings, current_user.id)


@router.post(
    "/direct",
    response_model=ConversationOut,
    summary="Create or retrieve a 1:1 direct conversation",
)
async def create_or_get_direct_conversation(
    payload: DirectConversationCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    conv = conversation_service.get_or_create_direct_conversation(
        db, settings, current_user.id, payload.peer_user_id
    )
    await _broadcast_conversation_update(conv)
    return conv


@router.post(
    "/group",
    response_model=ConversationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new group conversation",
)
async def create_group_conversation(
    payload: GroupConversationCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    conv = conversation_service.create_group_conversation(
        db, settings, current_user.id, payload
    )
    await _broadcast_conversation_update(conv)
    return conv


@router.get(
    "/{conversation_id}",
    response_model=ConversationOut,
    summary="Get conversation details and members",
)
def get_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    return conversation_service.get_conversation_detail(
        db, settings, conversation_id, current_user.id
    )


@router.patch(
    "/{conversation_id}",
    response_model=ConversationOut,
    summary="Update group name or description (admin only)",
)
async def update_group(
    conversation_id: str,
    payload: GroupConversationUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    conv = conversation_service.update_group_conversation(
        db, settings, conversation_id, current_user.id, payload
    )
    await _broadcast_conversation_update(conv)
    return conv


@router.post(
    "/{conversation_id}/avatar",
    response_model=ConversationOut,
    summary="Upload a group avatar image (admin only)",
)
async def upload_group_avatar(
    conversation_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    conv = await conversation_service.save_group_avatar(
        db, settings, conversation_id, current_user.id, file
    )
    await _broadcast_conversation_update(conv)
    return conv


@router.post(
    "/{conversation_id}/members",
    response_model=ConversationOut,
    summary="Add members to a group (admin only)",
)
async def add_group_members(
    conversation_id: str,
    payload: GroupMembersAddIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    conv = conversation_service.add_group_members(
        db, settings, conversation_id, current_user.id, payload.user_ids
    )
    await _broadcast_conversation_update(conv)
    return conv


@router.patch(
    "/{conversation_id}/members/{user_id}",
    response_model=ConversationOut,
    summary="Update a group member's role (admin only)",
)
async def update_group_member_role(
    conversation_id: str,
    user_id: str,
    payload: GroupMemberRoleUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    conv = conversation_service.update_group_member_role(
        db, settings, conversation_id, current_user.id, user_id, payload.role
    )
    await _broadcast_conversation_update(conv)
    return conv


@router.delete(
    "/{conversation_id}/members/{user_id}",
    summary="Remove a group member (admin) or leave group (self)",
)
async def remove_group_member(
    conversation_id: str,
    user_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, object]:
    updated, remaining_ids = conversation_service.remove_group_member(
        db, settings, conversation_id, current_user.id, user_id
    )
    if remaining_ids:
        refreshed = conversation_service.get_conversation_detail(
            db, settings, conversation_id, remaining_ids[0]
        )
        await _broadcast_conversation_update(refreshed)
    await ws_manager.send_to_user(
        user_id,
        "conversation.removed",
        {"conversation_id": conversation_id},
    )
    return {
        "removed_user_id": user_id,
        "conversation": updated.model_dump(mode="json") if updated else None,
    }


@router.patch(
    "/{conversation_id}/disappearing",
    response_model=ConversationOut,
    summary="Configure disappearing messages timer for a conversation",
)
async def update_disappearing_timer(
    conversation_id: str,
    payload: DisappearingTimerUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ConversationOut:
    conv, sys_msg = conversation_service.set_disappearing_timer(
        db, settings, conversation_id, current_user.id, payload.timer_seconds
    )
    member_ids = [m.user_id for m in conv.members]
    await _broadcast_conversation_update(conv)
    await ws_manager.broadcast_to_users(
        member_ids,
        "message.new",
        {"message": sys_msg.model_dump(mode="json")},
    )
    return conv
