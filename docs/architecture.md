# System Architecture

## High-Level Overview

- **Frontend (`frontend/`)**: Independent Next.js App Router SPA communicating over REST (`credentials: "include"` with `HttpOnly` cookies) and WebSockets (`WS /ws?ticket=<single-use-ticket>`).
- **Backend (`backend/`)**: Modular FastAPI application organized into `api/routes` (HTTP/WS boundaries), `services` (domain logic), `schemas` (Pydantic v2 validation), `models` (SQLAlchemy 2.0 ORM), and `ws` (`ConnectionManager`).
- **Database**: SQLite configured with `PRAGMA foreign_keys=ON`, `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, and `PRAGMA busy_timeout=5000`, managed via Alembic migrations.

## Database Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ contacts : owns
    users ||--o{ contacts : targeted_by
    users ||--o{ conversation_members : joins
    conversations ||--o{ conversation_members : has
    conversations ||--o{ messages : contains
    users ||--o{ messages : sends
    messages ||--o{ messages : replies_to
    messages ||--o{ message_receipts : tracks
    users ||--o{ message_receipts : receives
    messages ||--o{ attachments : includes
    messages ||--o{ reactions : has
    users ||--o{ reactions : reacts
    users ||--o{ ws_tickets : requests
```

## Security Model

1. **Password Storage:** Passwords are hashed using Argon2 via `pwdlib`.
2. **Session Management:** Login and registration issue a signed JWT stored in an `HttpOnly` cookie (`signal_session`), protecting tokens from XSS extraction while also supporting `Authorization: Bearer` headers for API clients and automated tests.
3. **Mock OTP Protection:** `otp_challenges` stores SHA-256 hashed 6-digit codes with `expires_at` (default 300s) and `attempts` / `max_attempts` (default 5) enforcement.
4. **WebSocket Authentication:** Clients call `POST /api/v1/auth/ws-ticket` to mint a 30-second, single-use random ticket whose SHA-256 digest is stored in `ws_tickets`. On `/ws?ticket=...`, the server consumes the ticket atomically (`used_at`) so long-lived JWTs never appear in query parameters or proxy logs.
5. **Authorization:** Every private route validates membership (`ConversationMember`) before reading/sending messages, viewing/downloading attachments, or modifying group settings (`role == "admin"`). Direct messaging rejects requests (`403`) whenever either user has blocked the other (`Contact.is_blocked`), while group conversations remain unaffected. Disappearing expiration (`Message.expires_at`) and message edit/delete ownership (`Message.sender_id`) are enforced in the backend service layer.

## Deployment Requirements (SQLite + WebSockets)

- **Single Worker:** Run Uvicorn with `--workers 1` (`uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1`).
- **Persistent Storage:** Mount persistent volumes for `backend/data/` (SQLite database + `-wal`/`-shm` files) and `backend/uploads/`.
- **TLS & Proxy Headers:** Terminate HTTPS/WSS at Nginx/Caddy/load balancer with `Upgrade`, `Connection: upgrade`, and `proxy_read_timeout 3600s`.
- **Production Env Vars:** Set `APP_ENV=production`, a 32+ byte random `JWT_SECRET_KEY`, `AUTH_COOKIE_SECURE=true`, and explicit `CORS_ORIGINS`.
