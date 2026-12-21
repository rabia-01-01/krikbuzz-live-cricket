-- Krikbuzz Live — Migration 003
-- Adds the remaining strict CHECK constraints from db.sql idempotently.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_email_normalized') THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_email_normalized CHECK (email = LOWER(BTRIM(email)));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_name_length') THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_name_length CHECK (CHAR_LENGTH(BTRIM(name)) BETWEEN 2 AND 80);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_balls_total_runs') THEN
    ALTER TABLE balls
      ADD CONSTRAINT chk_balls_total_runs CHECK (total_runs = runs_batter + runs_extras);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_balls_illegal_extra') THEN
    ALTER TABLE balls
      ADD CONSTRAINT chk_balls_illegal_extra CHECK (
        (extra_type IN ('wide', 'no_ball') AND is_legal = FALSE)
        OR (extra_type IS NULL OR extra_type NOT IN ('wide', 'no_ball'))
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_predictions_points_awarded') THEN
    ALTER TABLE predictions
      ADD CONSTRAINT chk_predictions_points_awarded CHECK (points_awarded IN (0, 3, 10));
  END IF;
END $$;
