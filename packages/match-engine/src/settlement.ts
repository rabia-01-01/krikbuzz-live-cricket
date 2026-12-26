import {
  bucketForOverRuns,
  isOverComplete,
  scorePredictionBucket,
  type PredictionBucket
} from "@krikbuzz/domain";
import type {
  LeaderboardEntryDto,
  WsLeaderboardUpdateEvent,
  WsPredictionUpdateEvent
} from "@krikbuzz/contracts";
import type { DbClient } from "@krikbuzz/database";

/**
 * Fetches deterministic leaderboard rows inside a transaction or pool query.
 */
export async function queryLeaderboardInTx(
  client: DbClient,
  matchId: string,
  limit = 25
): Promise<LeaderboardEntryDto[]> {
  const res = await client.query<{
    user_id: string;
    name: string;
    points: string;
    correct_predictions: string;
    incorrect_predictions: string;
  }>(
    `SELECT
       p.user_id,
       u.name,
       COALESCE(SUM(p.points_awarded), 0) AS points,
       COUNT(*) FILTER (WHERE p.points_awarded = 10) AS correct_predictions,
       COUNT(*) FILTER (WHERE p.points_awarded = 0) AS incorrect_predictions
     FROM predictions p
     INNER JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1 AND p.status = 'scored'
     GROUP BY p.user_id, u.name
     ORDER BY points DESC, correct_predictions DESC, u.name ASC, p.user_id ASC
     LIMIT $2`,
    [matchId, limit]
  );

  return res.rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.user_id,
    name: row.name,
    points: Number(row.points),
    correctPredictions: Number(row.correct_predictions),
    incorrectPredictions: Number(row.incorrect_predictions)
  }));
}

/**
 * Settles all pending predictions for a completed over (6 legal balls).
 * Idempotent: skips if prediction_over_results already has a record.
 */
export async function settleCompletedOverInTx(
  client: DbClient,
  matchId: string,
  cycleNumber: number,
  innings: number,
  overNumber: number
): Promise<boolean> {
  const overAgg = await client.query<{
    legal_balls: string;
    total_runs: string;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE is_legal = TRUE) AS legal_balls,
       COALESCE(SUM(total_runs), 0) AS total_runs
     FROM balls
     WHERE match_id = $1 AND cycle_number = $2 AND innings = $3 AND over_number = $4`,
    [matchId, cycleNumber, innings, overNumber]
  );

  const legalBalls = Number(overAgg.rows[0]?.legal_balls ?? 0);
  if (!isOverComplete(legalBalls)) {
    return false;
  }

  const totalRuns = Number(overAgg.rows[0]?.total_runs ?? 0);
  const winningBucket: PredictionBucket = bucketForOverRuns(totalRuns);

  const insertResult = await client.query(
    `INSERT INTO prediction_over_results (match_id, cycle_number, innings, over_number, total_runs, winning_bucket)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (match_id, cycle_number, innings, over_number) DO NOTHING
     RETURNING id`,
    [matchId, cycleNumber, innings, overNumber, totalRuns, winningBucket]
  );

  if (insertResult.rowCount === 0) {
    return false;
  }

  const pendingRes = await client.query<{ id: string; bucket: PredictionBucket }>(
    `SELECT id, bucket
     FROM predictions
     WHERE match_id = $1 AND cycle_number = $2 AND innings = $3 AND over_number = $4 AND status = 'pending'`,
    [matchId, cycleNumber, innings, overNumber]
  );

  for (const pred of pendingRes.rows) {
    const scored = scorePredictionBucket(pred.bucket, winningBucket);
    await client.query(
      `UPDATE predictions
       SET points_awarded = $2, status = 'scored', scored_at = NOW()
       WHERE id = $1`,
      [pred.id, scored.points]
    );
  }

  const predictionEvent: WsPredictionUpdateEvent = {
    type: "prediction_update",
    matchId,
    cycleNumber,
    innings,
    over: overNumber,
    totalRuns,
    winningBucket,
    settledCount: pendingRes.rowCount ?? 0
  };

  await client.query(
    `INSERT INTO outbox_events (match_id, event_type, payload)
     VALUES ($1, 'prediction_update', $2::jsonb)`,
    [matchId, JSON.stringify(predictionEvent)]
  );

  const leaderboard = await queryLeaderboardInTx(client, matchId, 25);
  const leaderboardEvent: WsLeaderboardUpdateEvent = {
    type: "leaderboard_update",
    matchId,
    leaderboard
  };

  await client.query(
    `INSERT INTO outbox_events (match_id, event_type, payload)
     VALUES ($1, 'leaderboard_update', $2::jsonb)`,
    [matchId, JSON.stringify(leaderboardEvent)]
  );

  return true;
}

/**
 * When an innings ends before an over reaches 6 legal balls, void pending predictions for that over.
 */
export async function voidIncompleteOverPredictionsInTx(
  client: DbClient,
  matchId: string,
  cycleNumber: number,
  innings: number
): Promise<number> {
  const res = await client.query(
    `UPDATE predictions
     SET status = 'void', points_awarded = 0, scored_at = NOW()
     WHERE match_id = $1 AND cycle_number = $2 AND innings = $3 AND status = 'pending'
     RETURNING id`,
    [matchId, cycleNumber, innings]
  );
  return res.rowCount ?? 0;
}

/**
 * Restart-safe catch-up: settles any pending predictions whose over already has
 * 6+ legal balls committed in PostgreSQL.
 */
export async function settlePendingCompletedOversInTx(
  client: DbClient,
  matchId: string
): Promise<number> {
  const candidates = await client.query<{
    cycle_number: number;
    innings: number;
    over_number: number;
  }>(
    `SELECT DISTINCT p.cycle_number, p.innings, p.over_number
     FROM predictions p
     INNER JOIN balls b
       ON b.match_id = p.match_id
      AND b.cycle_number = p.cycle_number
      AND b.innings = p.innings
      AND b.over_number = p.over_number
     WHERE p.match_id = $1 AND p.status = 'pending'
     GROUP BY p.cycle_number, p.innings, p.over_number
     HAVING COUNT(*) FILTER (WHERE b.is_legal = TRUE) >= 6`,
    [matchId]
  );

  let settledOvers = 0;
  for (const row of candidates.rows) {
    const ok = await settleCompletedOverInTx(client, matchId, row.cycle_number, row.innings, row.over_number);
    if (ok) settledOvers += 1;
  }
  return settledOvers;
}
