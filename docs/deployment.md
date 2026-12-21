# Krikbuzz Live — Deployment Guide

## Environment Variables

Copy `.env.example` to `.env` and configure:
- `DATABASE_URL` — PostgreSQL connection string
- `REDIS_URL` — Redis connection string (optional; falls back cleanly to local bus/limiter)
- `JWT_SECRET` — Required in production (minimum 16–32 random chars)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Seeds the admin account securely on first run
- `AI_PROVIDER` (`gemini` | `groq` | `openrouter`), `AI_API_KEY`, `AI_MODEL` — Server-side only; never exposed to the web bundle
- `SIMULATOR_ENABLED=true`, `SIMULATOR_INTERVAL_MS=2500`
- `EMBED_WORKER=false` on API nodes when running `apps/worker` separately

## Docker Compose Deployment

```bash
docker compose up -d --build
```

Services started:
1. `postgres` (PostgreSQL 16 with healthcheck and persistent volume)
2. `redis` (Redis 7 AOF with healthcheck and persistent volume)
3. `api` (`apps/api`, `EMBED_WORKER=false`, port `4000`)
4. `worker` (`apps/worker`, leader-locked demo simulator, outbox relay, AI commentary worker)
5. `web` (`apps/web`, Next.js standalone build, port `3000`)

## Migrations & Seeds

Migrations run automatically on startup via `runMigrations(pool)` and are safe to run explicitly:
```bash
npm run db:migrate
npm run db:seed
```
