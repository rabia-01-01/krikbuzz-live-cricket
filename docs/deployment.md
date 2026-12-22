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

Migrations (`001_initial_schema.sql`, `002_prediction_cycle_number.sql`, `003_strict_constraints.sql`) run automatically on API/worker startup and are safe to execute manually:

```powershell
npm run db:migrate
npm run db:seed
```

## 4. Backup, Restore & Rollback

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
