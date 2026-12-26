# Supabase Setup Guide — Krikbuzz Live

Krikbuzz Live uses **PostgreSQL** (`pg`) with transactional row locks (`FOR UPDATE`), advisory locks (`pg_try_advisory_lock`), immutable `balls`, `outbox_events`, and `ai_jobs` — all of which run natively on **Supabase PostgreSQL** with zero code rewrite.

## 1. Connect to Your Supabase Project

1. Create a project at https://supabase.com/dashboard.
2. Open **Project Settings → Database → Connection string (URI)** and copy the PostgreSQL URI.
3. Paste it into your gitignored `.env` (never commit `.env` or expose `SUPABASE_SERVICE_ROLE_KEY` in `NEXT_PUBLIC_*`):
   ```env
   DATABASE_URL=postgresql://postgres.<project-ref>:<password>@<host>:6543/postgres
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_ANON_KEY=<your-anon-key>
   SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
   ```
   `packages/database/src/pool.ts` **automatically enables SSL** for `*.supabase.co`, `*.supabase.com`, and `sslmode=require`.

## 2. Apply Migrations & Seed

Run all migrations (including `006_supabase_rls_security.sql`, which enables **RLS** on every `public` table and sets `security_invoker = true` on `v_innings_scorecard`):

```powershell
npm run db:migrate
npm run db:seed
```

## 3. Local Docker Mode

Because full self-hosted Supabase requires a large multi-container stack, local `docker-compose.yml` uses `postgres:16-alpine` with the exact same migrations, RLS policies, and `security_invoker` view so local tests match Supabase behaviour identically.
