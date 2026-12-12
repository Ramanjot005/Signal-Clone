# API & WebSocket Specification

Base REST prefix: `/api/v1`  
WebSocket endpoint: `WS /ws?ticket=<single_use_ticket>`

---

## REST Endpoints

### Health
- `GET /health` — Verifies API & SQLite connectivity (`SELECT 1`).

### Authentication & Profile
- `POST /api/v1/auth/otp/request` — Request a 6-digit mock OTP challenge (`identifier`, `purpose`).
- `POST /api/v1/auth/otp/verify` — Verify OTP code (enforces expiry & max attempts); returns `verification_token`.
- `POST /api/v1/auth/register` — Register with `username` and/or `phone_number`, `password`, `display_name`, and `verification_token`. Sets `HttpOnly` cookie.
- `POST /api/v1/auth/login` — Authenticate with `identifier` (username or phone) and `password`. Sets `HttpOnly` cookie.
- `POST /api/v1/auth/logout` — Clears session cookie and marks user offline.
- `GET /api/v1/auth/me` — Get current authenticated user.
- `PATCH /api/v1/auth/me` — Update `display_name`, `about`, or `avatar_url`.
- `POST /api/v1/auth/me/avatar` — Upload PNG/JPEG/WEBP/GIF profile avatar.
- `GET /api/v1/auth/avatars/{filename}` — Fetch stored avatar image.
- `POST /api/v1/auth/ws-ticket` — Issue a 30-second, single-use WebSocket ticket.

### Users & Contacts
- `GET /api/v1/users/search?q=...` — Search registered users (excludes caller).
- `GET /api/v1/contacts` — List caller's contacts with `is_online` and `last_seen_at`.
- `POST /api/v1/contacts` — Add contact by `contact_user_id` or `identifier`.
- `PATCH /api/v1/contacts/{contact_id}` — Update `nickname` or `is_blocked` (owner only).
- `DELETE /api/v1/contacts/{contact_id}` — Delete contact (owner only).

### Conversations & Groups
- `GET /api/v1/conversations` — List caller's conversations sorted by latest activity, with unread counts and last message preview.
- `POST /api/v1/conversations/direct` — Get or create unique 1:1 conversation (`peer_user_id`).
- `POST /api/v1/conversations/group` — Create group (`name`, `description`, `member_ids`); creator becomes `admin`.
- `GET /api/v1/conversations/{id}` — Get conversation detail and members (member only).
- `PATCH /api/v1/conversations/{id}` — Update group `name` or `description` (admin only).
- `POST /api/v1/conversations/{id}/avatar` — Upload group avatar (admin only).
- `POST /api/v1/conversations/{id}/members` — Add group members (admin only).
- `PATCH /api/v1/conversations/{id}/members/{user_id}` — Promote/demote member role (admin only).
- `DELETE /api/v1/conversations/{id}/members/{user_id}` — Remove member (admin) or leave group (self).
- `PATCH /api/v1/conversations/{id}/disappearing` — Set or clear `timer_seconds` disappearing messages timer (direct chat member or group admin) and broadcast system notice.

### Messages, Receipts, Reactions & Attachments
- `GET /api/v1/conversations/{id}/messages?before_id=...&limit=50` — Cursor-paginated non-expired message history.
- `POST /api/v1/conversations/{id}/messages` — Send message (`content`, `client_msg_id`, `reply_to_id`, `attachment_ids`). Persists before broadcasting and computes `expires_at` when disappearing timer is active.
- `PATCH /api/v1/messages/{id}` — Edit own non-deleted, non-expired text message and broadcast `message.updated`.
- `DELETE /api/v1/messages/{id}` — Soft-delete own non-expired message (`is_deleted=True`, clears content) and broadcast `message.updated`.
- `POST /api/v1/conversations/{id}/read` — Mark messages up to `up_to_message_id` as `read`.
- `POST /api/v1/messages/{id}/reactions` — Toggle emoji reaction on a message.
- `GET /api/v1/messages/search?q=...&conversation_id=...` — Search non-deleted, non-expired messages in caller's authorized conversations.
- `POST /api/v1/attachments` — Upload validated file attachment (max 10 MB, executables blocked).
- `GET /api/v1/attachments/{id}` — Download/preview attachment (conversation members only; rejects deleted/expired parent messages).

---

## WebSocket Events

### Client → Server
- `message.send`: `{ conversation_id, client_msg_id, content?, reply_to_id?, attachment_ids? }`
- `message.edit`: `{ message_id, content }`
- `message.delete`: `{ message_id }`
- `message.delivered`: `{ conversation_id, message_ids: string[] }`
- `message.read`: `{ conversation_id, up_to_message_id? }`
- `typing.start`: `{ conversation_id }`
- `typing.stop`: `{ conversation_id }`
- `reaction.toggle`: `{ message_id, emoji }`
- `ping`: `{}`

### Server → Client
- `connection.ready`: `{ user_id, server_time }`
- `message.ack`: `{ client_msg_id, message }`
- `message.new`: `{ message }`
- `message.updated`: `{ message }`
- `receipt.update`: `{ conversation_id, message_ids, user_id, status, timestamp }`
- `typing.update`: `{ conversation_id, user_id, is_typing }`
- `presence.update`: `{ user_id, is_online, last_seen_at }`
- `reaction.update`: `{ conversation_id, message_id, reactions }`
- `conversation.updated`: `{ conversation }`
- `conversation.removed`: `{ conversation_id }`
- `pong`: `{ server_time }`
- `error`: `{ code, detail, client_msg_id? }`
