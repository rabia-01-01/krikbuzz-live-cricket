-- ============================================================================
-- Krikbuzz Live — Complete PostgreSQL Database Schema (db.sql)
-- Source of truth: docs/project_overview.md (Sections 7, 8, 9, 10, 11, 13, 14, 21)
--
-- Features:
--   • Idempotent DDL (safe to run on a fresh PostgreSQL 15+ database)
--   • UUID primary keys via pgcrypto (TEXT PK for matches so ID 'demo' is exact)
--   • Strict foreign keys, CHECK constraints, unique constraints & indexes
--   • UTC timestamps (TIMESTAMPTZ)
--   • Automatic updated_at trigger helper
--   • Includes core tables, transactional outbox, async AI jobs, and bonus tables
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Helper trigger for updated_at columns ───────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 1. USERS (Section 5, 6, 7)
-- Public signup always creates role = 'fan'.
-- Admin accounts are seeded via environment variables / CLI seed only.
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan'
                CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_email_normalized CHECK (email = LOWER(BTRIM(email))),
  CONSTRAINT chk_users_name_length CHECK (CHAR_LENGTH(BTRIM(name)) BETWEEN 2 AND 80)
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE users IS 'Registered fans and seeded admins. Passwords stored as Argon2id/bcrypt hashes only.';

-- ============================================================================
-- 2. MATCHES (Section 7, 9)
-- ID is TEXT so the always-live demo fixture can use exact ID 'demo'.
-- ============================================================================
CREATE TABLE IF NOT EXISTS matches (
  id                      TEXT PRIMARY KEY,
  title                   TEXT NOT NULL,
  format                  TEXT NOT NULL DEFAULT 'T20'
                          CHECK (format IN ('T20', 'ODI', 'Test', 'T10', 'TheHundred')),
  status                  TEXT NOT NULL DEFAULT 'live'
                          CHECK (status IN ('scheduled', 'live', 'innings_break', 'completed')),
  team_a_id               TEXT NOT NULL,
  team_b_id               TEXT NOT NULL,
  team_a_name             TEXT NOT NULL,
  team_b_name             TEXT NOT NULL,
  team_a_short_name       TEXT NOT NULL,
  team_b_short_name       TEXT NOT NULL,
  venue                   TEXT NOT NULL,
  current_innings         INTEGER NOT NULL DEFAULT 1 CHECK (current_innings >= 1),
  batting_team_id         TEXT NOT NULL,
  bowling_team_id         TEXT NOT NULL,
  target                  INTEGER CHECK (target IS NULL OR target > 0),
  total_overs_per_innings INTEGER NOT NULL DEFAULT 20 CHECK (total_overs_per_innings >= 1),
  last_seq                BIGINT NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  cycle_number            INTEGER NOT NULL DEFAULT 1 CHECK (cycle_number >= 1),
  is_demo                 BOOLEAN NOT NULL DEFAULT FALSE,
  simulator_paused        BOOLEAN NOT NULL DEFAULT FALSE,
  innings_summary         TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_status ON matches (status);
CREATE INDEX IF NOT EXISTS idx_matches_is_demo ON matches (is_demo);

DROP TRIGGER IF EXISTS trg_matches_updated_at ON matches;
CREATE TRIGGER trg_matches_updated_at
  BEFORE UPDATE ON matches
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE matches IS 'Match metadata, authoritative match state, and locked sequence counter (last_seq).';

-- ============================================================================
-- 3. PLAYERS (Section 7)
-- ============================================================================
CREATE TABLE IF NOT EXISTS players (
  id            TEXT PRIMARY KEY,
  team_id       TEXT NOT NULL,
  name          TEXT NOT NULL,
  short_name    TEXT NOT NULL,
  role          TEXT NOT NULL,
  batting_order INTEGER NOT NULL DEFAULT 1 CHECK (batting_order >= 1),
  metadata      JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_players_team_order ON players (team_id, batting_order);

COMMENT ON TABLE players IS 'Team rosters for matches and simulator state.';

-- ============================================================================
-- 4. BALLS — Immutable Delivery Log (Section 7, 8, 9, 10)
-- Every delivery is immutable once committed.
-- Wides and no-balls set is_legal = FALSE and do not count toward legal overs.
-- Sequence numbers (seq) are strictly increasing per match.
-- ============================================================================
CREATE TABLE IF NOT EXISTS balls (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id            TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_number        INTEGER NOT NULL DEFAULT 1 CHECK (cycle_number >= 1),
  innings             INTEGER NOT NULL CHECK (innings >= 1),
  seq                 BIGINT NOT NULL CHECK (seq >= 1),
  over_number         INTEGER NOT NULL CHECK (over_number >= 1),
  ball_in_over        INTEGER NOT NULL CHECK (ball_in_over >= 1),
  batter_id           TEXT NOT NULL REFERENCES players(id),
  bowler_id           TEXT NOT NULL REFERENCES players(id),
  runs_batter         INTEGER NOT NULL DEFAULT 0 CHECK (runs_batter >= 0),
  runs_extras         INTEGER NOT NULL DEFAULT 0 CHECK (runs_extras >= 0),
  total_runs          INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
  extra_type          TEXT CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye', 'penalty')),
  is_legal            BOOLEAN NOT NULL DEFAULT TRUE,
  is_wicket           BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type         TEXT,
  dismissed_player_id TEXT REFERENCES players(id),
  commentary          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_balls_match_seq UNIQUE (match_id, seq),
  CONSTRAINT chk_balls_total_runs CHECK (total_runs = runs_batter + runs_extras),
  CONSTRAINT chk_balls_illegal_extra CHECK (
    (extra_type IN ('wide', 'no_ball') AND is_legal = FALSE)
    OR (extra_type IS NULL OR extra_type NOT IN ('wide', 'no_ball'))
  )
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq
  ON balls (match_id, seq);

CREATE INDEX IF NOT EXISTS idx_balls_match_innings_over
  ON balls (match_id, innings, over_number);

CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_over
  ON balls (match_id, cycle_number, innings, over_number);

CREATE INDEX IF NOT EXISTS idx_balls_match_batter
  ON balls (match_id, cycle_number, innings, batter_id);

COMMENT ON TABLE balls IS 'Immutable committed ball-by-ball deliveries. Authoritative source for scorecards and replay.';

-- ============================================================================
-- 5. PREDICTIONS (Section 7, 10, 12)
-- One prediction per (match_id, user_id, innings, over_number).
-- Buckets: 0-5, 6-10, 11+.
-- Scoring: exact = 10 pts, adjacent = 3 pts, non-adjacent = 0 pts.
-- Incomplete over at innings end -> status = 'void', points_awarded = 0.
-- ============================================================================
CREATE TABLE IF NOT EXISTS predictions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id       TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_number   INTEGER NOT NULL DEFAULT 1 CHECK (cycle_number >= 1),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  innings        INTEGER NOT NULL CHECK (innings >= 1),
  over_number    INTEGER NOT NULL CHECK (over_number >= 1),
  bucket         TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points_awarded INTEGER NOT NULL DEFAULT 0 CHECK (points_awarded IN (0, 3, 10)),
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'scored', 'void')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scored_at      TIMESTAMPTZ,
  CONSTRAINT uq_predictions_user_cycle_over UNIQUE (match_id, cycle_number, user_id, innings, over_number)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_over
  ON predictions (match_id, innings, over_number);

CREATE INDEX IF NOT EXISTS idx_predictions_match_user
  ON predictions (match_id, user_id);

CREATE INDEX IF NOT EXISTS idx_predictions_leaderboard
  ON predictions (match_id, status, user_id)
  WHERE status = 'scored';

COMMENT ON TABLE predictions IS 'Fan over-run predictions, locked before the first delivery of the target over.';

-- ============================================================================
-- 6. PREDICTION_OVER_RESULTS (Section 7 — Recommended)
-- Idempotent settlement record for each completed over (6 legal balls).
-- ============================================================================
CREATE TABLE IF NOT EXISTS prediction_over_results (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id       TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_number   INTEGER NOT NULL DEFAULT 1 CHECK (cycle_number >= 1),
  innings        INTEGER NOT NULL CHECK (innings >= 1),
  over_number    INTEGER NOT NULL CHECK (over_number >= 1),
  total_runs     INTEGER NOT NULL CHECK (total_runs >= 0),
  winning_bucket TEXT NOT NULL CHECK (winning_bucket IN ('0-5', '6-10', '11+')),
  settled_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_prediction_over_cycle_result UNIQUE (match_id, cycle_number, innings, over_number)
);

COMMENT ON TABLE prediction_over_results IS 'Records final winning bucket per completed over to guarantee idempotent settlement.';

-- ============================================================================
-- 7. CHAT_MESSAGES (Section 7, 10, 13)
-- Rate limit: max 5 messages per user per match per rolling 10-second window.
-- Abusive messages return HTTP 422 and are never broadcast or stored approved.
-- ============================================================================
CREATE TABLE IF NOT EXISTS chat_messages (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id          TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text              TEXT NOT NULL CHECK (CHAR_LENGTH(BTRIM(text)) BETWEEN 1 AND 400),
  moderation_status TEXT NOT NULL DEFAULT 'approved'
                    CHECK (moderation_status IN ('approved', 'blocked', 'review')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created
  ON chat_messages (match_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_rate_limit
  ON chat_messages (match_id, user_id, created_at DESC);

COMMENT ON TABLE chat_messages IS 'Moderated match chat messages. Only approved messages appear in the public stream.';

-- ============================================================================
-- 8. AI_JOBS (Section 7, 14 — Recommended)
-- Asynchronous queue for ball-by-ball commentary and innings summaries.
-- Never blocks ball persistence or WebSocket delivery.
-- ============================================================================
CREATE TABLE IF NOT EXISTS ai_jobs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  ball_id    UUID REFERENCES balls(id) ON DELETE CASCADE,
  job_type   TEXT NOT NULL CHECK (job_type IN ('commentary', 'innings_summary')),
  status     TEXT NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  attempts   INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  result     JSONB,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_pending
  ON ai_jobs (created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_ai_jobs_match_ball
  ON ai_jobs (match_id, ball_id);

DROP TRIGGER IF EXISTS trg_ai_jobs_updated_at ON ai_jobs;
CREATE TRIGGER trg_ai_jobs_updated_at
  BEFORE UPDATE ON ai_jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE ai_jobs IS 'Async job queue for non-blocking AI commentary and innings summaries.';

-- ============================================================================
-- 9. OUTBOX_EVENTS (Section 11 — Transactional Outbox)
-- Guarantees persist-before-publish: events are committed in the same DB
-- transaction as the ball write, then relayed to Redis / WebSocket nodes.
-- ============================================================================
CREATE TABLE IF NOT EXISTS outbox_events (
  id              BIGSERIAL PRIMARY KEY,
  match_id        TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  event_type      TEXT NOT NULL
                  CHECK (event_type IN (
                    'ball',
                    'chat',
                    'commentary',
                    'prediction_update',
                    'leaderboard_update',
                    'match_status',
                    'innings_summary'
                  )),
  seq             BIGINT,
  payload         JSONB NOT NULL,
  published_at    TIMESTAMPTZ,
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished
  ON outbox_events (next_attempt_at, id)
  WHERE published_at IS NULL;

COMMENT ON TABLE outbox_events IS 'Transactional outbox ensuring crash-safe delivery from PostgreSQL to Redis/WS.';

-- ============================================================================
-- 10. INNINGS_SUMMARIES (Optional Bonus — Section 14D)
-- Stores up to 3 fact-checkable highlights with source references per innings.
-- ============================================================================
CREATE TABLE IF NOT EXISTS innings_summaries (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id     TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  innings      INTEGER NOT NULL CHECK (innings >= 1),
  highlights   JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_innings_summary UNIQUE (match_id, cycle_number, innings)
);

-- ============================================================================
-- 11. PUSH_SUBSCRIPTIONS & NOTIFICATION_LOG (Optional Bonus — Section 21)
-- Enforces idempotency per (match_id, seq, notification_type).
-- ============================================================================
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh_key TEXT NOT NULL,
  auth_key   TEXT NOT NULL,
  opted_in   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS push_notification_log (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id          TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq               BIGINT NOT NULL,
  notification_type TEXT NOT NULL,
  sent_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_push_notification_idempotency UNIQUE (match_id, seq, notification_type)
);

-- ============================================================================
-- Helpful authoritative scorecard view (derived strictly from committed balls)
-- ============================================================================
CREATE OR REPLACE VIEW v_innings_scorecard AS
SELECT
  b.match_id,
  b.cycle_number,
  b.innings,
  SUM(b.total_runs) AS total_runs,
  COUNT(*) FILTER (WHERE b.is_wicket = TRUE) AS wickets,
  COUNT(*) FILTER (WHERE b.is_legal = TRUE) AS legal_balls,
  (COUNT(*) FILTER (WHERE b.is_legal = TRUE) / 6)::TEXT
    || '.'
    || (COUNT(*) FILTER (WHERE b.is_legal = TRUE) % 6)::TEXT AS overs_display,
  CASE
    WHEN COUNT(*) FILTER (WHERE b.is_legal = TRUE) = 0 THEN 0.00
    ELSE ROUND(
      SUM(b.total_runs)::NUMERIC / (COUNT(*) FILTER (WHERE b.is_legal = TRUE)::NUMERIC / 6.0),
      2
    )
  END AS run_rate
FROM balls b
GROUP BY b.match_id, b.cycle_number, b.innings;
