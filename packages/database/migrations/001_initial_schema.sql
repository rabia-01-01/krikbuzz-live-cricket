-- Krikbuzz Live — Initial PostgreSQL Schema
-- Idempotent migration (safe to inspect and run cleanly on fresh database)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Users ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('fan', 'admin')) DEFAULT 'fan',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Matches ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'T20',
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'live', 'innings_break', 'completed')) DEFAULT 'live',
  team_a_id TEXT NOT NULL,
  team_b_id TEXT NOT NULL,
  team_a_name TEXT NOT NULL,
  team_b_name TEXT NOT NULL,
  team_a_short_name TEXT NOT NULL,
  team_b_short_name TEXT NOT NULL,
  venue TEXT NOT NULL,
  current_innings INTEGER NOT NULL DEFAULT 1,
  batting_team_id TEXT NOT NULL,
  bowling_team_id TEXT NOT NULL,
  target INTEGER,
  total_overs_per_innings INTEGER NOT NULL DEFAULT 20,
  last_seq BIGINT NOT NULL DEFAULT 0,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  innings_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Players ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  role TEXT NOT NULL,
  batting_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_players_team_id ON players (team_id, batting_order);

-- ── Balls (immutable committed deliveries) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS balls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  innings INTEGER NOT NULL CHECK (innings >= 1),
  seq BIGINT NOT NULL CHECK (seq >= 1),
  over_number INTEGER NOT NULL CHECK (over_number >= 1),
  ball_in_over INTEGER NOT NULL CHECK (ball_in_over >= 1),
  batter_id TEXT NOT NULL REFERENCES players(id),
  bowler_id TEXT NOT NULL REFERENCES players(id),
  runs_batter INTEGER NOT NULL DEFAULT 0 CHECK (runs_batter >= 0),
  runs_extras INTEGER NOT NULL DEFAULT 0 CHECK (runs_extras >= 0),
  total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
  extra_type TEXT CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye', 'penalty')),
  is_legal BOOLEAN NOT NULL DEFAULT TRUE,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type TEXT,
  dismissed_player_id TEXT REFERENCES players(id),
  commentary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_innings_over ON balls (match_id, cycle_number, innings, over_number);
CREATE INDEX IF NOT EXISTS idx_balls_match_batter ON balls (match_id, cycle_number, innings, batter_id);

-- ── Predictions ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  innings INTEGER NOT NULL CHECK (innings >= 1),
  over_number INTEGER NOT NULL CHECK (over_number >= 1),
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points_awarded INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending', 'scored', 'void')) DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scored_at TIMESTAMPTZ,
  UNIQUE (match_id, user_id, innings, over_number)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_over ON predictions (match_id, innings, over_number);
CREATE INDEX IF NOT EXISTS idx_predictions_match_user ON predictions (match_id, user_id);

-- ── Prediction Over Results ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS prediction_over_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings INTEGER NOT NULL,
  over_number INTEGER NOT NULL,
  total_runs INTEGER NOT NULL,
  winning_bucket TEXT NOT NULL CHECK (winning_bucket IN ('0-5', '6-10', '11+')),
  settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, innings, over_number)
);

-- ── Chat Messages ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  moderation_status TEXT NOT NULL CHECK (moderation_status IN ('approved', 'blocked', 'review')) DEFAULT 'approved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages (match_id, created_at DESC);

-- ── Transactional Outbox (persist-before-publish) ────────────────────────────
CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  seq BIGINT,
  payload JSONB NOT NULL,
  published_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished
  ON outbox_events (next_attempt_at, id)
  WHERE published_at IS NULL;

-- ── Async AI Jobs (commentary / innings summaries) ───────────────────────────
CREATE TABLE IF NOT EXISTS ai_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  ball_id UUID REFERENCES balls(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK (job_type IN ('commentary', 'innings_summary')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'failed')) DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  result JSONB,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_pending
  ON ai_jobs (created_at)
  WHERE status = 'pending';
