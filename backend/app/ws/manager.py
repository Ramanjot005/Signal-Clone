from collections import defaultdict
from typing import Any

from fastapi import WebSocket


class ConnectionManager:
    """In-memory WebSocket connection registry supporting multiple tabs per user."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, user_id: str, websocket: WebSocket) -> bool:
        """Accept socket and register it; returns True if user just came online."""
        await websocket.accept()
        was_offline = len(self._connections[user_id]) == 0
        self._connections[user_id].add(websocket)
        return was_offline

    def disconnect(self, user_id: str, websocket: WebSocket) -> bool:
        """Remove socket; returns True if user has no remaining active sockets."""
        sockets = self._connections.get(user_id)
        if not sockets:
            return False
        sockets.discard(websocket)
        if not sockets:
            self._connections.pop(user_id, None)
            return True
        return False

    def is_online(self, user_id: str) -> bool:
        """Return whether user currently has at least one active WebSocket."""
        return bool(self._connections.get(user_id))

    async def send_to_user(
        self, user_id: str, event_type: str, data: dict[str, Any]
    ) -> None:
        """Send a JSON event to every active connection owned by user_id."""
        sockets = list(self._connections.get(user_id, ()))
        if not sockets:
            return
        payload = {"type": event_type, "data": data}
        dead: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(user_id, ws)

    async def broadcast_to_users(
        self,
        user_ids: list[str],
        event_type: str,
        data: dict[str, Any],
        *,
        exclude_user_id: str | None = None,
    ) -> None:
        """Broadcast an event to multiple users."""
        for uid in set(user_ids):
            if exclude_user_id and uid == exclude_user_id:
                continue
            await self.send_to_user(uid, event_type, data)

    async def disconnect_user(self, user_id: str, code: int = 4001) -> None:
        """Close and remove all active WebSocket connections for a user."""
        sockets = list(self._connections.pop(user_id, ()))
        for ws in sockets:
            try:
                await ws.close(code=code)
            except Exception:
                pass


ws_manager = ConnectionManager()
