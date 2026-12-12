from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.deps import get_current_user
from app.db.base import utc_now
from app.db.session import get_db
from app.models.user import User
from app.schemas.message import (
    MarkReadIn,
    MessageCreateIn,
    MessageOut,
    MessagesPageOut,
    MessageUpdateIn,
    ReactionOut,
    ReactionToggleIn,
)
from app.services import message_service
from app.ws.manager import ws_manager

router = APIRouter(tags=["messages"])


@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=MessagesPageOut,
    summary="Retrieve paginated message history for a conversation",
)
def get_conversation_messages(
    conversation_id: str,
    before_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessagesPageOut:
    return message_service.list_messages(
        db,
        settings,
        conversation_id,
        current_user.id,
        before_id=before_id,
        limit=limit,
    )


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
    summary="Send a message in a conversation and broadcast over WebSockets",
)
async def send_conversation_message(
    conversation_id: str,
    payload: MessageCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    msg_out, recipient_ids, is_duplicate = message_service.send_message(
        db, settings, conversation_id, current_user.id, payload
    )
    if not is_duplicate:
        msg_json = msg_out.model_dump(mode="json")
        await ws_manager.send_to_user(
            current_user.id,
            "message.ack",
            {"client_msg_id": payload.client_msg_id, "message": msg_json},
        )
        await ws_manager.broadcast_to_users(
            recipient_ids,
            "message.new",
            {"message": msg_json},
            exclude_user_id=current_user.id,
        )
    return msg_out


@router.post(
    "/conversations/{conversation_id}/read",
    summary="Mark unread messages in a conversation as read",
)
async def mark_conversation_as_read(
    conversation_id: str,
    payload: MarkReadIn | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    up_to = payload.up_to_message_id if payload else None
    updated = message_service.mark_conversation_read(
        db, conversation_id, current_user.id, up_to_message_id=up_to
    )
    if updated:
        by_sender: dict[str, list[str]] = {}
        for message_id, sender_id in updated:
            by_sender.setdefault(sender_id, []).append(message_id)
        ts = utc_now().isoformat()
        for sender_id, msg_ids in by_sender.items():
            await ws_manager.send_to_user(
                sender_id,
                "receipt.update",
                {
                    "conversation_id": conversation_id,
                    "message_ids": msg_ids,
                    "user_id": current_user.id,
                    "status": "read",
                    "timestamp": ts,
                },
            )
    return {"marked_read": len(updated)}


@router.post(
    "/messages/{message_id}/reactions",
    response_model=list[ReactionOut],
    summary="Toggle an emoji reaction on a message",
)
async def toggle_message_reaction(
    message_id: str,
    payload: ReactionToggleIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ReactionOut]:
    conversation_id, reactions = message_service.toggle_reaction(
        db, message_id, current_user.id, payload.emoji
    )
    member_ids = message_service.get_conversation_member_ids(db, conversation_id)
    await ws_manager.broadcast_to_users(
        member_ids,
        "reaction.update",
        {
            "conversation_id": conversation_id,
            "message_id": message_id,
            "reactions": [r.model_dump(mode="json") for r in reactions],
        },
    )
    return reactions


@router.patch(
    "/messages/{message_id}",
    response_model=MessageOut,
    summary="Edit your own message",
)
async def edit_message(
    message_id: str,
    payload: MessageUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    msg_out, member_ids = message_service.edit_message(
        db, settings, message_id, current_user.id, payload.content
    )
    await ws_manager.broadcast_to_users(
        member_ids,
        "message.updated",
        {"message": msg_out.model_dump(mode="json")},
    )
    return msg_out


@router.delete(
    "/messages/{message_id}",
    response_model=MessageOut,
    summary="Soft-delete your own message",
)
async def delete_message(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MessageOut:
    msg_out, member_ids = message_service.delete_message(
        db, settings, message_id, current_user.id
    )
    await ws_manager.broadcast_to_users(
        member_ids,
        "message.updated",
        {"message": msg_out.model_dump(mode="json")},
    )
    return msg_out


@router.get(
    "/messages/search",
    response_model=list[MessageOut],
    summary="Search message history across authorized conversations",
)
def search_messages(
    q: str = Query(min_length=1, max_length=100),
    conversation_id: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[MessageOut]:
    return message_service.search_messages(
        db,
        settings,
        current_user.id,
        q,
        conversation_id=conversation_id,
        limit=limit,
    )
