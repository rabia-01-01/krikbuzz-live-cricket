-- Krikbuzz Live — Migration 004 (Phase 11 Optional Bonus)
-- Adds innings_summaries matching db.sql Section 10 for up to 3 fact-checkable highlights.

CREATE TABLE IF NOT EXISTS innings_summaries (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id     TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_number INTEGER NOT NULL DEFAULT 1,
  innings      INTEGER NOT NULL CHECK (innings >= 1),
  highlights   JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_innings_summary UNIQUE (match_id, cycle_number, innings)
);
