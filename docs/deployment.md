# Krikbuzz Live — Deployment & Operations Runbook

## 1. Environment Variables

Copy `.env.example` to `.env` and configure (never commit `.env` or expose secrets in `NEXT_PUBLIC_*`):
- `DATABASE_URL` — PostgreSQL connection string (use `POSTGRES_PORT=5433` if host port `5432` is already in use).
- `REDIS_URL` — Redis connection string (optional; falls back cleanly to local bus/limiter).
- `JWT_SECRET` — Required in production (`>= 32` random chars; placeholder values fail startup). Optional `JWT_PREVIOUS_SECRET` enables zero-downtime rotation.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Seeds the admin account securely on first run (`>= 12` chars in production).
- `AI_PROVIDER` (`gemini` | `groq` | `openrouter` | `none`), `AI_API_KEY`, optional `AI_API_KEY_FALLBACK`, `AI_MODEL` — server-side only.
- `SIMULATOR_ENABLED=true`, `SIMULATOR_INTERVAL_MS=2500` (must remain `<= 3000`).
- `EMBED_WORKER=false` on API nodes when running `apps/worker` separately.

## 2. Production Docker Compose Deployment

```powershell
$env:POSTGRES_PORT="5433"
docker compose up -d --build
docker compose ps
```

Services started:
1. `krikbuzz-postgres` (`postgres:16-alpine`, healthcheck, persistent volume)
2. `krikbuzz-redis` (`redis:7-alpine`, AOF enabled, healthcheck, persistent volume)
3. `krikbuzz-api` (`apps/api`, `NODE_ENV=production`, `EMBED_WORKER=false`, port `4000`, healthcheck `/api/health`)
4. `krikbuzz-worker` (`apps/worker`, leader-locked `demo` simulator, outbox relay, AI commentary worker)
5. `krikbuzz-web` (`apps/web`, Next.js standalone build, port `3000`)

## 3. Migrations & Seeds

Migrations (`001_initial_schema.sql` through `006_supabase_rls_security.sql`, where `006` provides standard PostgreSQL RLS + `security_invoker = true` view hardening) run automatically on API/worker startup and are safe to execute manually:

```powershell
npm run db:migrate
npm run db:seed
```

## 4. Vercel + Separate Persistent Backend Deployment Architecture

Krikbuzz Live is an npm-workspaces monorepo with three runtime apps:

| App | Runtime Shape | Recommended Production Target |
| --- | --- | --- |
| `apps/web` | Next.js 15 App Router frontend | **Vercel** |
| `apps/api` | Express REST API **+ persistent `/ws` WebSocket server** | **Persistent Node.js host** (Railway, Render, Fly.io, VPS, or Docker) |
| `apps/worker` | Long-running simulator, outbox relay, and AI commentary worker | **Persistent Node.js host** (separate service from API) |
| PostgreSQL | Primary database (`@krikbuzz/database`, `pg` pool + transactions) | **Managed PostgreSQL** in prod; **Docker PostgreSQL** locally |
| Redis | Pub/Sub fan-out + rate limiter | **Managed Redis** in prod; **Docker Redis** locally |

> **Why `apps/api` and `apps/worker` are NOT deployed as Vercel Serverless Functions:**
> - Vercel Functions do not support long-lived persistent WebSocket (`/ws`) connections required for replay-before-live fan-out and real-time updates.
> - `apps/worker` runs infinite background loops (match simulator tick every 2.5s, outbox relay, async AI job processor) that require a persistent process with PostgreSQL advisory leader locking.

### Step-by-Step Vercel Setup (`apps/web`)
1. Import `rabia-01-01/krikbuzz-live-cricket` into Vercel.
2. Keep **Root Directory** at the repository root (`.`) so npm workspaces resolve `@krikbuzz/contracts` cleanly — or set Root Directory to `apps/web` only if Vercel's workspace install detects the root lockfile.
3. Configure Build & Install settings:
   - **Install Command:** `npm ci`
   - **Build Command:** `npm run build --workspace=@krikbuzz/contracts && npm run build --workspace=@krikbuzz/web`
   - **Output Directory:** `apps/web/.next`
4. Set **public** Vercel environment variables (no secrets in `NEXT_PUBLIC_*`):
   - `NEXT_PUBLIC_API_BASE_URL` = `https://<your-api-host>` (no `localhost` or Docker hostnames)
   - `NEXT_PUBLIC_WS_BASE_URL` = `wss://<your-api-host>`
5. On the persistent `apps/api` service, set `WEB_ORIGIN` to your exact Vercel domain (`https://<your-app>.vercel.app`), `EMBED_WORKER=false`, `DATABASE_URL` (with `sslmode=require` for managed Postgres), `REDIS_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optional `AI_PROVIDER` / `AI_API_KEY`.
6. On the persistent `apps/worker` service, set `DATABASE_URL`, `REDIS_URL`, `SIMULATOR_ENABLED=true`, `SIMULATOR_INTERVAL_MS=2500`, and optional `AI_PROVIDER` / `AI_API_KEY`.
7. Test a Vercel **Preview Deployment** against the live API/WS endpoint (verify `/match/demo` scoreboard ticks, login/signup, predictions, leaderboard, chat, and Ask), then promote to Production.

## 5. Backup, Restore & Rollback

### Backup
```powershell
docker compose exec -T postgres pg_dump -U postgres -d krikbuzz > krikbuzz_backup.sql
```

### Restore (into an empty database)
```powershell
Get-Content krikbuzz_backup.sql | docker compose exec -T postgres psql -U postgres -d krikbuzz
```

### Verified Backup/Restore Drill (2026-12-22)
- Dumped live `krikbuzz` and restored cleanly into temporary `krikbuzz_restore_test`: `RESTORED_BALLS=2024` vs. `LIVE_BALLS=2025` (1 live delivery emitted by `krikbuzz-worker` during restore). Temporary database dropped cleanly afterward.
- Log secret scan across `api`, `worker`, and `web`: `ZERO_SECRETS_IN_LOGS`.

### Rollback
1. Stop app containers without removing database volumes: `docker compose stop api worker web`.
2. Deploy the previous image/tag (and restore DB from backup only if a migration corrupted data).
3. Verify `GET /api/health` returns `{"status":"ok"}` and `krikbuzz-worker` resumes monotonic `seq` emission.

## 5. Health & Monitoring Checks

- `GET /api/health` — public readiness (`{"status":"ok"}`).
- `GET /api/admin/status` — admin-only detailed status (database, Redis mode, AI provider mode, active WebSocket connections, simulator `lastSeq` / status).
- Watch logs for: simulator tick gaps, unpublished `outbox_events`, failed `ai_jobs`, Redis disconnects, and repeated `429`/`422` spikes.
- See [docs/secrets-management.md](secrets-management.md) for zero-downtime `JWT_SECRET` and `AI_API_KEY` rotation.
