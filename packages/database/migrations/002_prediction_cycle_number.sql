-- Krikbuzz Live — Migration 002
-- Aligns runtime schema with db.sql (triggers, CHECK constraints, v_innings_scorecard)
-- and adds cycle_number scoping to predictions & prediction_over_results so
-- continuous `demo` match cycles never collide on over numbers.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_matches_updated_at ON matches;
CREATE TRIGGER trg_matches_updated_at
  BEFORE UPDATE ON matches
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_ai_jobs_updated_at ON ai_jobs;
CREATE TRIGGER trg_ai_jobs_updated_at
  BEFORE UPDATE ON ai_jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Add cycle_number to predictions and scope uniqueness by cycle
ALTER TABLE predictions
  ADD COLUMN IF NOT EXISTS cycle_number INTEGER NOT NULL DEFAULT 1 CHECK (cycle_number >= 1);

ALTER TABLE predictions
  DROP CONSTRAINT IF EXISTS predictions_match_id_user_id_innings_over_number_key;
ALTER TABLE predictions
  DROP CONSTRAINT IF EXISTS uq_predictions_user_over;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_predictions_user_cycle_over'
  ) THEN
    ALTER TABLE predictions
      ADD CONSTRAINT uq_predictions_user_cycle_over
      UNIQUE (match_id, cycle_number, user_id, innings, over_number);
  END IF;
END $$;

-- Add cycle_number to prediction_over_results and scope uniqueness by cycle
ALTER TABLE prediction_over_results
  ADD COLUMN IF NOT EXISTS cycle_number INTEGER NOT NULL DEFAULT 1 CHECK (cycle_number >= 1);

ALTER TABLE prediction_over_results
  DROP CONSTRAINT IF EXISTS prediction_over_results_match_id_innings_over_number_key;
ALTER TABLE prediction_over_results
  DROP CONSTRAINT IF EXISTS uq_prediction_over_result;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_prediction_over_cycle_result'
  ) THEN
    ALTER TABLE prediction_over_results
      ADD CONSTRAINT uq_prediction_over_cycle_result
      UNIQUE (match_id, cycle_number, innings, over_number);
  END IF;
END $$;

-- Authoritative scorecard view (matches db.sql)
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
