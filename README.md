# virtualgc: Remote Webcam Game Platform

Remote candidates use their **phone camera** as the webcam for a game running on the host's Windows PC.

```
Candidate phone camera ─WebRTC─▶ LiveKit ─▶ /host/obs-feed ─▶ OBS Browser Source ─▶ OBS Virtual Camera ─▶ Game
Game window ─getDisplayMedia─▶ host page ─WebRTC─▶ LiveKit ─▶ candidate's phone (and people waiting in line)
Host mic ◀──────────────────────── two-way voice ────────────────────────▶ candidate mic
```

Only one candidate holds the game slot at a time. Everyone else waits in a live queue and can watch the game.

- **Run it free on your own Windows PC (simplest):** [docs/windows-guide.md](docs/windows-guide.md), using `setup.bat` once, then `start.bat` each play day
- **Host guide (OBS, virtual camera, game, headphones):** [docs/host-setup.md](docs/host-setup.md)
- **Deploying to a server with HTTPS:** [docs/deployment.md](docs/deployment.md)

---

## Architecture

One Node.js process serves everything on one port:

| Part | Where | What it does |
|---|---|---|
| Express server | `server/index.ts` | Serves the API, the Socket.IO realtime channel and the Next.js pages, all on one port. Also blocks protected pages for anyone not logged in (`server/pageGuard.ts`). |
| Slot state machine | `server/slot/engine.ts` | All slot and queue logic: `EMPTY → RESERVED → OCCUPIED`, timeouts, heartbeat watchdog. Commands run **one at a time**, so two candidates can never claim the slot at once. Unit-tested in `tests/unit/engine.test.ts`. |
| Persistence | `server/slot/prismaStore.ts` | Saves each command's changes to PostgreSQL in **one transaction**. Database indexes are a second guard: at most one slot holder, and at most one open queue entry per candidate. State is reloaded after a restart. |
| Realtime | `server/realtime.ts` | Socket.IO events: `slot:update`, `queue:update`, `you:reserved`, `you:live`, `session:ending-soon`, `session:ended`, `host:message`, `heartbeat`, `host:send-message`. |
| REST API | `server/routes/*.ts` | Auth, candidate, host, history/CSV and settings endpoints. Input is validated with Zod. |
| Media | LiveKit | The backend only issues short-lived (10 min), role-scoped tokens. When a turn ends, the server disconnects that candidate from LiveKit. |
| Pages | `src/app` | Next.js (App Router) + Tailwind. Candidate pages: `/`, `/register`, `/login`, `/lobby`, `/session`, `/done`, `/guide`. Host pages: `/host`, `/host/history`, `/host/candidates`, `/host/settings`, `/host/obs-feed`. |

> **Run exactly one app instance.** The slot engine lives in memory in that single process, which is what makes the slot claim atomic. With about 100 people in the queue at most, one small server is plenty.

### LiveKit roles

| Identity | Can publish | Subscribes to |
|---|---|---|
| `host` | game screen share, microphone | everything |
| `cand-<id>` (active candidate only) | camera, microphone | host screen + host mic |
| `spec-<id>` (waiting candidates) | nothing (hidden) | the game screen only |
| `obs-feed` | nothing (hidden) | the active candidate's camera |

The active candidate's tracks are restricted to `host` and `obs-feed`, so people waiting in line never see or hear the candidate.

### Choices worth knowing

- **Registration code.** The registration form has a *Registration code* field that game staff type in. The host sets the code in **Settings**; it isn't case-sensitive. If the code is empty, registration is closed.
- **Login.** After registering, the candidate gets an email with a single-use login link (valid 15 minutes). There is no password. The email layer (`server/auth/email.ts`) is an interface, so SMS or a code-based login can be swapped in later.
- **Skip vs Kick.** *Skip* passes the current candidate and puts them at the back of the queue. *Kick* removes them from the queue entirely.
- **History.** No-shows are recorded as zero-length sessions with reason `NO_SHOW`, so they show up in history and in the CSV.
- **LiveKit SDK.** The UI uses `livekit-client` directly rather than `@livekit/components-react`. That gives exact control over the OBS feed page and iOS Safari behaviour.

---

## Local setup

Requirements: Node.js 22+, Docker (for PostgreSQL and LiveKit), or your own PostgreSQL and LiveKit.

```bash
cp .env.example .env              # defaults work for local development
docker compose up -d              # PostgreSQL + LiveKit (dev keys)
npm install
npx prisma migrate deploy         # create tables
npm run db:seed                   # create the host account from HOST_EMAIL / HOST_PASSWORD
npm run dev                       # http://localhost:3000
```

1. Open `http://localhost:3000/host/login` and log in with `HOST_EMAIL` / `HOST_PASSWORD`.
2. Go to **Settings** and set a **Registration code**, for example `STAFF2026`.
3. Open `http://localhost:3000/register` in another browser and register using that code.
4. In development, no email is sent. The login link is printed in the server log (`email.magic_link`).

### Testing with a real phone (HTTPS is required)

Phone browsers only allow the camera on **https://** pages. Both the app and LiveKit must be reachable over HTTPS/WSS from the phone.

The easiest local setup:

1. **LiveKit:** create a free project at LiveKit Cloud. Put its `wss://…` URL, API key and secret in `.env` (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`).
2. **App:** start a tunnel to port 3000 and set `APP_BASE_URL` in `.env` to the tunnel's https address, then restart `npm run dev`. Either of these works:
   - `cloudflared tunnel --url http://localhost:3000`
   - `ngrok http 3000`
3. Open the tunnel URL on the phone.

### Environment variables

| Variable | Purpose |
|---|---|
| `APP_BASE_URL` | Public URL of the app (used in login emails and the OBS URL) |
| `PORT` | HTTP port (default 3000) |
| `SESSION_SECRET` | 32+ random characters for signing login cookies (`openssl rand -hex 32`) |
| `DATABASE_URL` | PostgreSQL connection string |
| `LIVEKIT_URL` | LiveKit URL **as browsers reach it** (`wss://…` in production) |
| `LIVEKIT_API_URL` | Optional: LiveKit URL as the server reaches it, if different (e.g. `http://livekit:7880` in Docker) |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | LiveKit credentials (the secret must be 32+ characters for self-hosted) |
| `LIVEKIT_ROOM` | Room name (default `game`) |
| `HOST_EMAIL` / `HOST_PASSWORD` | Host account, applied by `npm run db:seed` (re-run it to change the password) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `EMAIL_FROM` | Email provider for login links. Any SMTP service works (Brevo, Mailgun, SES, Gmail app password…). If `SMTP_HOST` is empty, links are only printed to the log (development). |
| `APP_DOMAIN`, `LIVEKIT_DOMAIN`, `POSTGRES_PASSWORD` | Used only by `docker-compose.prod.yml` |

---

## Tests

```bash
npm test               # unit tests for the slot state machine (25 tests)
npm run typecheck
```

End-to-end tests drive real browsers with a fake camera, microphone and screen share against a real LiveKit server. They need a running dev server with the test-only login shortcut enabled:

```bash
ENABLE_DEV_LOGIN=1 SLOT_HEARTBEAT_TIMEOUT_MS=6000 SLOT_RECONNECT_GRACE_MS=4000 npm run dev
```

```bash
npm run test:e2e
```

What the e2e suite covers:

- **Media:** video flows both ways, two-way audio works, the OBS feed shows the candidate and goes black after the session.
- **Slot and queue:** simultaneous joins, no-show timeout, closing the tab releases the slot after the grace period, live queue positions, host controls.
- **Access:** protected pages and APIs, registration code, magic link, consent, approval, ban, and LiveKit publish permissions.
- **Full run:** three candidates in a row ending COMPLETED, TIMEOUT and KICKED, with correct history durations, notes, score and CSV.

`ENABLE_DEV_LOGIN` and the `SLOT_*` timing overrides are ignored when `NODE_ENV=production`.

---

## Known limitations

1. **Exclusive full-screen games capture as black.** Run the game in windowed or borderless mode. The tip is shown next to the *Share game screen* button.
2. **Some games or anti-cheat systems reject virtual cameras.** That is outside this project's control. Yours accepts OBS Virtual Camera.
3. **Screen-share delay.** The candidate sees the game slightly delayed (typically under a second). If it lags, lower the resolution or fps on the dashboard.
4. **Echo.** Without headphones, the host's voice can loop back. Echo cancellation is on, but headphones are best on both sides.
5. **iOS Safari** can drop the connection when the phone locks or the candidate switches apps. The page warns them and reconnects. If they stay away longer than 20 s + 30 s grace, the slot is released (`DISCONNECTED`).
6. **Single instance.** See the note under Architecture.
7. **No recording.** No video or audio is stored.
