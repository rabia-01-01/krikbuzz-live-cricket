import type { DbPool } from "../pool.js";

export interface BallRecord {
  id: string;
  matchId: string;
  innings: number;
  seq: number;
  over: number;
  ballInOver: number;
  batterId: string;
  batterName: string;
  bowlerId: string;
  bowlerName: string;
  runsBatter: number;
  runsExtras: number;
  totalRuns: number;
  extraType: "wide" | "no_ball" | "bye" | "leg_bye" | "penalty" | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayerId: string | null;
  commentary: string | null;
  createdAt: string;
}

/**
 * Single authoritative repository query for reading deliveries after a sequence cursor.
 * Shared by REST (`GET /api/matches/:id/balls?since=<seq>`) and WebSocket (`/ws`) replay
 * so history and live replay can never drift.
 */
export async function queryBallsSince(
  pool: DbPool,
  matchId: string,
  since: number
): Promise<BallRecord[]> {
  const res = await pool.query<{
    id: string;
    match_id: string;
    innings: number;
    seq: string;
    over_number: number;
    ball_in_over: number;
    batter_id: string;
    batter_name: string;
    bowler_id: string;
    bowler_name: string;
    runs_batter: number;
    runs_extras: number;
    total_runs: number;
    extra_type: BallRecord["extraType"];
    is_legal: boolean;
    is_wicket: boolean;
    wicket_type: string | null;
    dismissed_player_id: string | null;
    commentary: string | null;
    created_at: Date;
  }>(
    `SELECT
       b.id, b.match_id, b.innings, b.seq, b.over_number, b.ball_in_over,
       b.batter_id, pb.name AS batter_name,
       b.bowler_id, pw.name AS bowler_name,
       b.runs_batter, b.runs_extras, b.total_runs, b.extra_type,
       b.is_legal, b.is_wicket, b.wicket_type, b.dismissed_player_id,
       b.commentary, b.created_at
     FROM balls b
     INNER JOIN players pb ON pb.id = b.batter_id
     INNER JOIN players pw ON pw.id = b.bowler_id
     WHERE b.match_id = $1 AND b.seq > $2
     ORDER BY b.seq ASC`,
    [matchId, since]
  );

  return res.rows.map((row) => ({
    id: row.id,
    matchId: row.match_id,
    innings: row.innings,
    seq: Number(row.seq),
    over: row.over_number,
    ballInOver: row.ball_in_over,
    batterId: row.batter_id,
    batterName: row.batter_name,
    bowlerId: row.bowler_id,
    bowlerName: row.bowler_name,
    runsBatter: row.runs_batter,
    runsExtras: row.runs_extras,
    totalRuns: row.total_runs,
    extraType: row.extra_type,
    isLegal: row.is_legal,
    isWicket: row.is_wicket,
    wicketType: row.wicket_type,
    dismissedPlayerId: row.dismissed_player_id,
    commentary: row.commentary,
    createdAt: row.created_at.toISOString()
  }));
}
