# Production Deployment Guide

This guide covers deploying Signal Desktop Clone with persistent SQLite storage, persistent attachment storage, HTTPS/WSS, and WebSocket support.

---

## Critical Architecture Constraints

1. **Single Backend Worker Only (`--workers 1`):**
   - SQLite allows one concurrent writer at a time, and `ConnectionManager` keeps active WebSocket sockets in process memory.
   - Always deploy FastAPI/Uvicorn as **1 instance with `--workers 1`**.
2. **Persistent Disk Storage:**
   - Mount durable storage for both the SQLite database directory (`signal.db`, `signal.db-wal`, `signal.db-shm`) and `UPLOAD_DIR` (avatars & message attachments).
   - Do **not** deploy the backend on serverless functions or ephemeral filesystems.
3. **HTTPS & WSS + Cookie Alignment:**
   - Serve the frontend via `https://` and configure `NEXT_PUBLIC_API_URL=https://...` and `NEXT_PUBLIC_WS_URL=wss://...`.
   - Prefer hosting frontend and backend under the same parent site (e.g., `https://app.yourdomain.com` and `https://api.yourdomain.com`, or behind a single Nginx/Caddy reverse proxy) so `HttpOnly` cookies work cleanly across all browsers.
   - If frontend and backend are on completely different domains, set `AUTH_COOKIE_SECURE=true` and `AUTH_COOKIE_SAMESITE=none`.

---

## Recommended Hosting Topology

- **Option A (Managed PaaS):**
  - **Frontend:** Vercel (root directory `frontend/`) with `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` set at build time.
  - **Backend:** Render (Web Service with Persistent Disk mounted at `/data` and `/uploads`), Railway (with Volume), or Fly.io (1 machine + persistent Volume).
- **Option B (Single VPS / Docker Compose):**
  - Run [docker-compose.yml](../docker-compose.yml) behind **Caddy** or **Nginx** for automatic TLS (`https://` + `wss://`).

---

## Required Production Environment Variables

### Backend (`backend/.env`)
| Variable | Example / Requirement |
|---|---|
| `APP_ENV` | `production` |
| `DEBUG` | `false` |
| `JWT_SECRET_KEY` | Random 32+ character secret (`openssl rand -hex 32`) — app refuses to boot in production with the dev default |
| `DATABASE_URL` | `sqlite:////data/signal.db` |
| `UPLOAD_DIR` | `/uploads` |
| `CORS_ORIGINS` | `https://your-frontend-domain.com` |
| `AUTH_COOKIE_SECURE` | `true` |
| `AUTH_COOKIE_SAMESITE` | `lax` (same-site/proxy) or `none` (cross-domain HTTPS) |
| `SEED_DEMO_DATA` | `false` (default) or `true` to idempotently seed demo accounts on startup |

### Frontend (`frontend/.env.local` / Build Args)
| Variable | Example |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.yourdomain.com` |
| `NEXT_PUBLIC_WS_URL` | `wss://api.yourdomain.com` |

---

## Seeding Demo Accounts on Render (Production)

The backend runs `alembic upgrade head` on startup, which creates empty database tables without demo users. To make the 5 demo accounts (`alice`, `bob`, `charlie`, `diana`, `evan`) available safely in production without overwriting existing passwords or deleting data:

### Option A: Automatic Idempotent Startup Seeding (Recommended for Render)

Works on **all Render plans** (including Free tier without Shell access) and both **Docker** (`backend/Dockerfile`) and **Python** runtimes:

1. Open your backend service in the **Render Dashboard** → **Environment**.
2. Set `SEED_DEMO_DATA=true`.
3. Verify your cross-origin auth settings if your frontend is hosted on Vercel:
   - `APP_ENV=production`
   - `CORS_ORIGINS=https://signal-clone-lilac.vercel.app` (exact origin, no trailing slash)
   - `AUTH_COOKIE_SECURE=true`
   - `AUTH_COOKIE_SAMESITE=none`
4. Click **Save, rebuild, and deploy** (or **Manual Deploy** → **Deploy latest commit**).

On boot, after `alembic upgrade head` finishes, FastAPI runs the idempotent demo seeder during startup:
- Creates any missing demo accounts (`alice`, `bob`, `charlie`, `diana`, `evan`) with Argon2-hashed demo credentials and generated avatar PNGs.
- Safely seeds demo contacts, 1:1 chats, and the `Signal Core Team` group conversation.
- Never overwrites existing user passwords, never deletes data, and never creates duplicate users.

> **Ephemeral vs. Persistent Disk Note:** Render Free web services reset their local filesystem on redeploy/spin-down. Keeping `SEED_DEMO_DATA=true` ensures demo accounts are recreated cleanly on every cold start. On paid Render instances with a Persistent Disk mounted at `/data` and `/uploads`, you may keep `SEED_DEMO_DATA=true` (re-runs are a no-op) or set it back to `false` after the initial deploy.

### Option B: Manual One-Off Seed via Render Shell (Paid Render Plans)

If you prefer not to enable startup seeding and your Render plan includes Shell access:

1. Open your Render backend service → **Shell**.
2. Run the migrations check and idempotent seed module:

```sh
alembic upgrade head && python -m app.db.seed
```

---

## Example Nginx Reverse Proxy (HTTPS + WebSockets)

```nginx
server {
    listen 443 ssl http2;
    server_name api.yourdomain.com;

    client_max_body_size 12M;

    location /ws {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
