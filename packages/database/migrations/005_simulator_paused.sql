-- Krikbuzz Live — Migration 005
-- Additive DB-backed simulator pause flag so admin pause/resume works identically
-- when apps/api runs with a separate apps/worker process (EMBED_WORKER=false).

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS simulator_paused BOOLEAN NOT NULL DEFAULT FALSE;
