# Deployment (small VPS with automatic HTTPS)

This runs the app, PostgreSQL, a self-hosted LiveKit server and Caddy (automatic HTTPS) on one Linux server with Docker Compose.

## 1. Server and DNS

- A small VPS: 2 vCPU / 2–4 GB RAM is enough for one live session plus ~100 waiting people. Pick a region close to your candidates.
- Two DNS **A records** pointing to the server's public IP, for example:
  - `play.example.com` → the app
  - `lk.example.com` → LiveKit
- Open these firewall ports (cloud provider firewall **and** `ufw` if used):

| Port | Protocol | Used for |
|---|---|---|
| 80, 443 | TCP | HTTPS (Caddy) |
| 443 | UDP | HTTP/3 (optional) |
| 7881 | TCP | WebRTC over TCP (fallback) |
| 7882 | UDP | WebRTC media |
| 3478 | UDP | TURN |
| 30000–30100 | UDP | TURN relay |

## 2. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
```

## 3. Get the code and configure

```bash
git clone https://github.com/gurus125/virtualgc.git
cd virtualgc
cp .env.example .env
```

Edit `.env`:

```ini
APP_DOMAIN=play.example.com
LIVEKIT_DOMAIN=lk.example.com
POSTGRES_PASSWORD=<long random string>
SESSION_SECRET=<openssl rand -hex 32>
LIVEKIT_API_KEY=<any name, e.g. vgc-prod>
LIVEKIT_API_SECRET=<openssl rand -hex 32>
HOST_EMAIL=you@example.com
HOST_PASSWORD=<strong password, 10+ characters>
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
EMAIL_FROM="Game Slot <no-reply@example.com>"
```

`DATABASE_URL`, `LIVEKIT_URL`, `LIVEKIT_API_URL` and `APP_BASE_URL` are filled in by `docker-compose.prod.yml` from the values above.

## 4. Start

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml logs -f app
```

On start the app applies database migrations and creates or updates the host account. Caddy gets certificates automatically (give it a minute on first start).

Open `https://play.example.com/host/login`, log in, set the **Registration code** in Settings, then follow [host-setup.md](host-setup.md).

## Updating

```bash
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

## Changing the host password

Change `HOST_PASSWORD` in `.env`, then:

```bash
docker compose -f docker-compose.prod.yml up -d app
```

## Backups

```bash
docker compose -f docker-compose.prod.yml exec postgres pg_dump -U vgc vgc > backup-$(date +%F).sql
```

## Using LiveKit Cloud instead of self-hosting

If you prefer not to run LiveKit yourself (no media ports to open):

1. Remove the `livekit` service and the `LIVEKIT_DOMAIN` block from `deploy/Caddyfile`.
2. In `docker-compose.prod.yml` under `app.environment`, set `LIVEKIT_URL` to your project's `wss://…livekit.cloud` URL, and delete `LIVEKIT_API_URL`.
3. Put the Cloud project's API key and secret in `.env`.

## Checks after deploying

- `https://play.example.com/api/health` returns `{"ok":true}`.
- Register a test candidate on a phone **using mobile data** (not your Wi-Fi). Play a session and confirm you see each other.
- Ask someone in a different city to complete a session.
- Logs are JSON lines; slot transitions appear as `slot.reserved`, `slot.live`, `slot.ended` and so on: `docker compose -f docker-compose.prod.yml logs app | grep slot.`

## Notes

- Run **one** `app` container only. The slot state machine is single-instance by design.
- `ENABLE_DEV_LOGIN` and test timing overrides do nothing in production.
- If phones on some networks can't connect, TURN is usually the issue: check UDP 3478 and 30000–30100 are open, or switch to LiveKit Cloud.
