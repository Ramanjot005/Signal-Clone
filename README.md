# Signal Desktop Clone

A full-stack real-time messaging platform replicating Signal Desktop's UI/UX and core 1:1 and group messaging workflows, built with **Next.js (TypeScript, Tailwind CSS, shadcn/ui)** and **FastAPI (SQLAlchemy, Alembic, SQLite, WebSockets)**.

> **Important Scope Note:** This project is a functional Signal-style messaging application built for engineering evaluation. It uses **mock OTP verification** (dev-preview 6-digit codes) and standard TLS/JWT/Argon2 transport & session security rather than Signal's production end-to-end encryption (X3DH / Double Ratchet).

---

## Tech Stack

- **Frontend:** Next.js 16 (App Router, TypeScript), Tailwind CSS v4, shadcn/ui primitives, Lucide icons
- **Backend:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, Uvicorn
- **Database:** SQLite (`PRAGMA foreign_keys=ON`, `journal_mode=WAL`, `busy_timeout=5000`)
- **Auth & Security:** Argon2 password hashing (`pwdlib`), JWT stored in `HttpOnly` cookies (+ `Bearer` header support), time-limited mock OTP with attempt limits, short-lived single-use WebSocket auth tickets
- **Real-Time:** Native FastAPI WebSockets (`ConnectionManager` with multi-tab support & automatic client reconnection)
- **Testing:** `pytest` + `httpx` + isolated per-test SQLite databases

---

## Project Structure

```text
Signal-Clone/
├── backend/
│   ├── alembic/                 # Database migrations
│   ├── app/
│   │   ├── api/routes/          # REST endpoints (auth, users, contacts, conversations, messages, attachments, health)
│   │   ├── core/                # Pydantic settings, Argon2/JWT security, auth dependencies
│   │   ├── db/                  # SQLAlchemy Base, SQLite engine/session, idempotent seed script
│   │   ├── models/              # Normalized ORM models (10 tables)
│   │   ├── schemas/             # Pydantic v2 request/response schemas
│   │   ├── services/            # Business logic layer
│   │   └── ws/                  # WebSocket ConnectionManager & event handler
│   └── tests/                   # Pytest integration & WebSocket test suite
├── frontend/
│   └── src/
│       ├── app/                 # App Router pages (/, /login, /register)
│       ├── components/          # Signal Desktop layout, sidebar, chat, modals, theme & providers
│       ├── lib/                 # Typed API client, WS client, helpers
│       └── types/               # Shared TypeScript interfaces
├── docs/
│   ├── architecture.md          # System architecture, ER diagram & deployment notes
│   └── api-spec.md              # REST & WebSocket protocol specification
└── README.md
```

---

## Local Development Setup

### 1. Backend Setup (`backend/`)

```powershell
cd backend
copy .env.example .env
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.db.seed
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000 --workers 1
```

- API docs: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/health`

> **Single-Worker Note:** Always run Uvicorn with `--workers 1` when using SQLite and the in-memory `ConnectionManager`. Running multiple worker processes isolates WebSocket connection tables per worker and increases SQLite write contention.

### 2. Frontend Setup (`frontend/`)

```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

- Open `http://localhost:3000` in your browser (use `localhost` rather than `127.0.0.1` so `HttpOnly` `SameSite=lax` cookies remain same-site with `http://localhost:8000`).

---

## Demo Accounts (Seeded Idempotently)

Run `.\.venv\Scripts\python.exe -m app.db.seed` inside `backend/` (or set `SEED_DEMO_DATA=true` in production environments such as Render). Re-running is safe and does not overwrite existing user passwords or delete existing data.

All seeded demo accounts share the local password: **`SignalDemo123!`**

| Username | Phone | Display Name | Notes |
|---|---|---|---|
| `alice` | `+15550101` | Alice Chen | Admin of **Signal Core Team** group |
| `bob` | `+15550102` | Bob Martinez | Active 1:1 chat with Alice & Evan |
| `charlie` | `+15550103` | Charlie Patel | Member of **Signal Core Team** |
| `diana` | `+15550104` | Diana Brooks | Member of **Signal Core Team** |
| `evan` | `+15550105` | Evan Wright | Member of **Signal Core Team** |

### Mock Phone + OTP Registration Flow (Local Evaluation)

1. Navigate to `http://localhost:3000/register`.
2. **Screen 1 (Phone Number):** Select a country code (with flag), enter any valid 7–15 digit phone number, and click **Continue**.
3. **Screen 2 (OTP Verification):** No real SMS is sent. In non-production (`APP_ENV != "production"`), the FastAPI backend persists a 6-digit challenge in SQLite (`otp_challenges`) and returns `mock_otp`, which is displayed transparently on screen with a 1-click **Autofill** helper, 6 individual OTP input boxes (with auto-advance, backspace, and paste support), and a 30-second resend countdown.
4. **Screen 3 (Profile Setup):** Upload an avatar with live preview, set Display Name, optional `@username`, password, and click **Complete Registration**.

---

## Key Features Implemented

- **Authentication & Security:** Username or phone registration with 6-digit mock OTP verification (expiry + 5-attempt lockout), Argon2 password hashing, `HttpOnly` cookie sessions, profile & avatar upload, and single-use 30-second WebSocket tickets (`POST /api/v1/auth/ws-ticket`) so JWTs never appear in WebSocket URLs.
- **Contacts & Presence:** Search registered users, add/remove contacts, custom nicknames, mutual direct-message enforcement when a contact is blocked (`Contact.is_blocked` blocks 1:1 DMs while preserving group chats), and real-time online/last-seen indicators.
- **1:1 & Group Messaging:** Unique canonical 1:1 conversations (`direct_key`), group creation, group avatar/name/description editing, admin role promotion/demotion, add/remove/leave membership controls, `client_msg_id` idempotency, cursor-paginated history, replies, emoji reactions, validated file/image attachments, and message search.
- **Disappearing Messages, Edit & Delete:** Configurable per-conversation disappearing messages timer (`disappearing_timer_seconds`, backend-enforced `expires_at` filtering in history, previews, unread counts, search, and downloads), sender-only inline message editing (`edited_at`), and safe soft deletion (`is_deleted`) synced in real time via `message.updated`.
- **Real-Time Sync & Receipts:** Multi-tab WebSocket fan-out, optimistic `sending → sent → delivered → read` status indicators, typing indicators, unread badges, toast notifications, and automatic missed-message sync on reconnect.
- **Signal Desktop UI & Keyboard Shortcuts:** Left navigation rail, conversation/contact sidebar, light theme default + dark mode toggle, responsive mobile/tablet/desktop layout, group/contact info drawer, explicit **Coming Soon** notices on Voice/Video call placeholders, plus `Ctrl+K` / `Cmd+K` search focus, `Escape` to close modals/drawers, and `Enter` / `Shift+Enter` composer shortcuts.

---

## Local SQLite Database, Uploads & Safe Migrations

- **Active SQLite Database:** `backend/data/signal.db` (`C:\Signal-Clone\backend\data\signal.db` when running from `C:\Signal-Clone`) configured in SQLite WAL mode with `PRAGMA foreign_keys=ON`.
- **Active Uploads & Avatars:** `backend/uploads/` (`C:\Signal-Clone\backend\uploads\attachments` and `C:\Signal-Clone\backend\uploads\avatars`).
- **Safe Backup & Migration Procedure:** Before applying Alembic upgrades against an existing SQLite database, flush WAL frames using SQLite's online `.backup()` API to an external path and run `alembic upgrade head`:

```powershell
cd C:\Signal-Clone\backend
.\.venv\Scripts\python.exe -c "import sqlite3; src = sqlite3.connect(r'data\signal.db'); dst = sqlite3.connect(r'..\signal_backup.db'); src.backup(dst); dst.close(); src.close()"
.\.venv\Scripts\python.exe -m alembic upgrade head
```

> Keep backups outside the repository root before committing so `.db` files are never tracked in Git.

### Performance & Resource Optimizations

- Batched unread counts (`GROUP BY conversation_id`) and latest non-expired message lookup (`ROW_NUMBER()` window query) in `list_conversations()` to eliminate N+1 SQL queries.
- Isolated `MessageComposer` input state, `React.memo(MessageBubble)`, `useMemo` in `ChatProvider`, and single-timeout client pruning for disappearing messages (zero background polling).

---

## Testing

```powershell
# Backend test suite (isolated temp SQLite DB per test)
cd backend
.\.venv\Scripts\python.exe -m pytest

# Frontend typecheck, lint & production build
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```

---

## Production Deployment

### Live Deployment

- **Frontend (Live Website):** https://signal-clone-lilac.vercel.app
- **Backend API:** https://signal-clone-3028.onrender.com
- **API Documentation:** https://signal-clone-3028.onrender.com/docs
- **Backend Health Check:** https://signal-clone-3028.onrender.com/health


Production Dockerfiles ([backend/Dockerfile](backend/Dockerfile), [frontend/Dockerfile](frontend/Dockerfile)), [docker-compose.yml](docker-compose.yml), and full hosting instructions are documented in [docs/deployment.md](docs/deployment.md) and [docs/architecture.md](docs/architecture.md).

- **API Specification:** See [docs/api-spec.md](docs/api-spec.md) for full REST and WebSocket event contracts.
- **Database & Storage:** Mount persistent volumes for SQLite (`/data`) and uploads (`/uploads`) and keep `--workers 1`.

---

## Known Limitations & Production Considerations

- **No Production E2EE:** Messages are stored as plaintext in SQLite on the server; Signal's cryptographic key exchange and Double Ratchet protocol are intentionally out of scope.
- **Voice & Video Calls:** Header call buttons are UI placeholders explicitly labeled **Coming Soon**; WebRTC media signaling is not implemented.
- **Mock OTP:** Registration OTPs are generated locally and returned in the API response (`mock_otp`) when `APP_ENV != "production"` instead of dispatching real SMS messages.
- **Single-Instance Scaling:** SQLite + local disk `uploads/` + in-memory `ConnectionManager` require persistent disk storage and a single Uvicorn worker (`--workers 1`). Horizontal scaling would require PostgreSQL, shared object storage, and Redis Pub/Sub.
- **Production Environment:** Set a strong `JWT_SECRET_KEY`, `APP_ENV=production`, `AUTH_COOKIE_SECURE=true`, HTTPS/WSS (`https://` and `wss://` in `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL`), and configure reverse proxy `Upgrade`/`Connection` WebSocket headers with extended read timeouts.
