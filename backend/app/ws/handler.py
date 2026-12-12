from typing import Any

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.db.base import utc_now
from app.db.session import SessionLocal
from app.models.user import User
from app.schemas.message import MessageCreateIn
from app.services import auth_service, message_service
from app.ws.manager import ws_manager

router = APIRouter(tags=["websocket"])


def _get_session_factory(websocket: WebSocket):
    return getattr(websocket.app.state, "session_factory", SessionLocal)


def _get_ws_settings(websocket: WebSocket) -> Settings:
    factory = getattr(websocket.app.state, "settings_factory", get_settings)
    return factory()


async def _send_ws_error(
    websocket: WebSocket,
    code: str,
    detail: str,
    client_msg_id: str | None = None,
) -> None:
    payload: dict[str, Any] = {"code": code, "detail": detail}
    if client_msg_id:
        payload["client_msg_id"] = client_msg_id
    await websocket.send_json({"type": "error", "data": payload})


@router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    ticket: str | None = Query(default=None),
) -> None:
    """Authenticate via single-use ticket and handle real-time messaging events."""
    if not ticket:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    session_factory = _get_session_factory(websocket)
    settings = _get_ws_settings(websocket)

    db = session_factory()
    try:
        user = auth_service.consume_ws_ticket(db, ticket)
        if user is None:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        user_id = user.id
        user.is_online = True
        user.last_seen_at = utc_now()
        db.commit()
        peer_ids = message_service.get_peer_user_ids_for_presence(db, user_id)
    finally:
        db.close()

    became_online = await ws_manager.connect(user_id, websocket)
    await websocket.send_json(
        {
            "type": "connection.ready",
            "data": {"user_id": user_id, "server_time": utc_now().isoformat()},
        }
    )

    if became_online and peer_ids:
        await ws_manager.broadcast_to_users(
            peer_ids,
            "presence.update",
            {
                "user_id": user_id,
                "is_online": True,
                "last_seen_at": utc_now().isoformat(),
            },
            exclude_user_id=user_id,
        )

    try:
        while True:
            raw = await websocket.receive_json()
            if not isinstance(raw, dict):
                await _send_ws_error(
                    websocket, "INVALID_FRAME", "WebSocket frame must be a JSON object."
                )
                continue

            event_type = raw.get("type")
            data = raw.get("data") or {}
            if not isinstance(data, dict):
                await _send_ws_error(
                    websocket, "INVALID_PAYLOAD", "Event data must be a JSON object."
                )
                continue

            if event_type == "ping":
                await websocket.send_json(
                    {
                        "type": "pong",
                        "data": {"server_time": utc_now().isoformat()},
                    }
                )
                continue

            db = session_factory()
            try:
                await _handle_event(
                    websocket=websocket,
                    db=db,
                    settings=settings,
                    user_id=user_id,
                    event_type=str(event_type),
                    data=data,
                )
            except HTTPException as exc:
                await _send_ws_error(
                    websocket,
                    f"HTTP_{exc.status_code}",
                    str(exc.detail),
                    client_msg_id=data.get("client_msg_id"),
                )
            except ValidationError as exc:
                await _send_ws_error(
                    websocket,
                    "VALIDATION_ERROR",
                    exc.errors()[0].get("msg", "Invalid event payload."),
                    client_msg_id=data.get("client_msg_id"),
                )
            finally:
                db.close()

    except WebSocketDisconnect:
        pass
    finally:
        became_offline = ws_manager.disconnect(user_id, websocket)
        if became_offline:
            db = session_factory()
            try:
                user_row = db.get(User, user_id)
                now = utc_now()
                if user_row is not None:
                    user_row.is_online = False
                    user_row.last_seen_at = now
                    db.commit()
                peer_ids = message_service.get_peer_user_ids_for_presence(
                    db, user_id
                )
            finally:
                db.close()

            if peer_ids:
                await ws_manager.broadcast_to_users(
                    peer_ids,
                    "presence.update",
                    {
                        "user_id": user_id,
                        "is_online": False,
                        "last_seen_at": now.isoformat(),
                    },
                    exclude_user_id=user_id,
                )


async def _handle_event(
    *,
    websocket: WebSocket,
    db,
    settings: Settings,
    user_id: str,
    event_type: str,
    data: dict[str, Any],
) -> None:
    if event_type == "message.send":
        conversation_id = data.get("conversation_id")
        if not isinstance(conversation_id, str) or not conversation_id:
            await _send_ws_error(
                websocket,
                "MISSING_CONVERSATION",
                "conversation_id is required.",
                client_msg_id=data.get("client_msg_id"),
            )
            return

        payload = MessageCreateIn(
            content=data.get("content"),
            client_msg_id=data.get("client_msg_id"),
            reply_to_id=data.get("reply_to_id"),
            attachment_ids=data.get("attachment_ids") or [],
        )
        msg_out, recipient_ids, is_duplicate = message_service.send_message(
            db, settings, conversation_id, user_id, payload
        )
        msg_json = msg_out.model_dump(mode="json")

        await ws_manager.send_to_user(
            user_id,
            "message.ack",
            {"client_msg_id": payload.client_msg_id, "message": msg_json},
        )
        if not is_duplicate:
            await ws_manager.broadcast_to_users(
                recipient_ids,
                "message.new",
                {"message": msg_json},
                exclude_user_id=user_id,
            )
        return

    if event_type == "message.delivered":
        conversation_id = data.get("conversation_id")
        message_ids = data.get("message_ids") or []
        if not isinstance(conversation_id, str) or not isinstance(message_ids, list):
            await _send_ws_error(
                websocket, "INVALID_PAYLOAD", "Invalid delivered receipt payload."
            )
            return

        updated = message_service.mark_messages_delivered(
            db, conversation_id, user_id, [str(mid) for mid in message_ids]
        )
        await _notify_receipts(conversation_id, user_id, "delivered", updated)
        return

    if event_type == "message.read":
        conversation_id = data.get("conversation_id")
        up_to_message_id = data.get("up_to_message_id")
        if not isinstance(conversation_id, str):
            await _send_ws_error(
                websocket, "INVALID_PAYLOAD", "conversation_id is required."
            )
            return

        updated = message_service.mark_conversation_read(
            db,
            conversation_id,
            user_id,
            up_to_message_id=str(up_to_message_id) if up_to_message_id else None,
        )
        await _notify_receipts(conversation_id, user_id, "read", updated)
        return

    if event_type in {"typing.start", "typing.stop"}:
        conversation_id = data.get("conversation_id")
        if not isinstance(conversation_id, str):
            return
        message_service.require_conversation_member(db, conversation_id, user_id)
        member_ids = message_service.get_conversation_member_ids(db, conversation_id)
        await ws_manager.broadcast_to_users(
            member_ids,
            "typing.update",
            {
                "conversation_id": conversation_id,
                "user_id": user_id,
                "is_typing": event_type == "typing.start",
            },
            exclude_user_id=user_id,
        )
        return

    if event_type == "reaction.toggle":
        message_id = data.get("message_id")
        emoji = data.get("emoji")
        if not isinstance(message_id, str) or not isinstance(emoji, str) or not emoji:
            await _send_ws_error(
                websocket, "INVALID_PAYLOAD", "message_id and emoji are required."
            )
            return

        conversation_id, reactions = message_service.toggle_reaction(
            db, message_id, user_id, emoji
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
        return

    if event_type == "message.edit":
        message_id = data.get("message_id")
        content = data.get("content")
        if (
            not isinstance(message_id, str)
            or not message_id
            or not isinstance(content, str)
            or not content.strip()
        ):
            await _send_ws_error(
                websocket,
                "INVALID_PAYLOAD",
                "message_id and non-empty content are required.",
            )
            return

        msg_out, member_ids = message_service.edit_message(
            db, settings, message_id, user_id, content.strip()
        )
        await ws_manager.broadcast_to_users(
            member_ids,
            "message.updated",
            {"message": msg_out.model_dump(mode="json")},
        )
        return

    if event_type == "message.delete":
        message_id = data.get("message_id")
        if not isinstance(message_id, str) or not message_id:
            await _send_ws_error(
                websocket, "INVALID_PAYLOAD", "message_id is required."
            )
            return

        msg_out, member_ids = message_service.delete_message(
            db, settings, message_id, user_id
        )
        await ws_manager.broadcast_to_users(
            member_ids,
            "message.updated",
            {"message": msg_out.model_dump(mode="json")},
        )
        return

    await _send_ws_error(
        websocket, "UNKNOWN_EVENT", f"Unsupported WebSocket event '{event_type}'."
    )


async def _notify_receipts(
    conversation_id: str,
    reader_id: str,
    status_value: str,
    updated: list[tuple[str, str]],
) -> None:
    if not updated:
        return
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
                "user_id": reader_id,
                "status": status_value,
                "timestamp": ts,
            },
        )
