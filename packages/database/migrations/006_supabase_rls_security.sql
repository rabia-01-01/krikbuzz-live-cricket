-- Krikbuzz Live — Migration 006 (PostgreSQL RLS & View Security Hardening)
-- Kept under its original filename to preserve applied `schema_migrations` history.
--   1. Enable Row-Level Security on every table in the `public` schema.
--   2. Set security_invoker = true on views (PostgreSQL 15+) so views respect caller RLS.
--   3. Keep private tables (users, ai_jobs, outbox_events, predictions, schema_migrations)
--      restricted; the backend API/worker connects as the database owner and remains the sole writer.

ALTER TABLE IF EXISTS users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS players ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS balls ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS prediction_over_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS ai_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS innings_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS schema_migrations ENABLE ROW LEVEL SECURITY;

-- Views bypass RLS by default; enforce caller permissions on Postgres 15+
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'v_innings_scorecard'
  ) THEN
    ALTER VIEW public.v_innings_scorecard SET (security_invoker = true);
  END IF;
END $$;

-- Read-only policies for public match data (idempotent)
DROP POLICY IF EXISTS "public_read_matches" ON matches;
CREATE POLICY "public_read_matches" ON matches FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_read_players" ON players;
CREATE POLICY "public_read_players" ON players FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_read_balls" ON balls;
CREATE POLICY "public_read_balls" ON balls FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_read_over_results" ON prediction_over_results;
CREATE POLICY "public_read_over_results" ON prediction_over_results FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_read_approved_chat" ON chat_messages;
CREATE POLICY "public_read_approved_chat" ON chat_messages FOR SELECT USING (moderation_status = 'approved');

DROP POLICY IF EXISTS "public_read_innings_summaries" ON innings_summaries;
CREATE POLICY "public_read_innings_summaries" ON innings_summaries FOR SELECT USING (true);
