import { Router } from "express";
import {
  calculateRequiredRunRate,
  computeInningsScore,
  formatScoreShort
} from "@krikbuzz/domain";
import type { MatchStatus, MatchSummaryDto } from "@krikbuzz/contracts";
import type { DbPool } from "@krikbuzz/database";
import { sendError } from "../../middleware/errors.js";

interface MatchRow {
  id: string;
  title: string;
  format: string;
  status: MatchStatus;
  team_a_id: string;
  team_b_id: string;
  team_a_name: string;
  team_b_name: string;
  team_a_short_name: string;
  team_b_short_name: string;
  venue: string;
  current_innings: number;
  batting_team_id: string;
  bowling_team_id: string;
  target: number | null;
  total_overs_per_innings: number;
  last_seq: string;
  cycle_number: number;
  is_demo: boolean;
  innings_summary: string | null;
}

async function buildMatchSummary(pool: DbPool, match: MatchRow): Promise<MatchSummaryDto> {
  const ballsRes = await pool.query<{
    innings: number;
    runs_batter: number;
    runs_extras: number;
    total_runs: number;
    extra_type: string | null;
    is_legal: boolean;
    is_wicket: boolean;
    over_number: number;
    ball_in_over: number;
  }>(
    `SELECT innings, runs_batter, runs_extras, total_runs, extra_type, is_legal, is_wicket, over_number, ball_in_over
     FROM balls
     WHERE match_id = $1 AND cycle_number = $2
     ORDER BY seq ASC`,
    [match.id, match.cycle_number]
  );

  const inn1 = computeInningsScore(
    ballsRes.rows
      .filter((b) => b.innings === 1)
      .map((b) => ({
        runsBatter: b.runs_batter,
        runsExtras: b.runs_extras,
        totalRuns: b.total_runs,
        extraType: b.extra_type,
        isLegal: b.is_legal,
        isWicket: b.is_wicket,
        over: b.over_number,
        ballInOver: b.ball_in_over
      }))
  );

  const inn2 = computeInningsScore(
    ballsRes.rows
      .filter((b) => b.innings === 2)
      .map((b) => ({
        runsBatter: b.runs_batter,
        runsExtras: b.runs_extras,
        totalRuns: b.total_runs,
        extraType: b.extra_type,
        isLegal: b.is_legal,
        isWicket: b.is_wicket,
        over: b.over_number,
        ballInOver: b.ball_in_over
      }))
  );

  const active = match.current_innings === 2 ? inn2 : inn1;
  const requiredRunRate =
    match.current_innings === 2 && match.target !== null
      ? calculateRequiredRunRate(match.target, inn2.runs, inn2.legalBalls, match.total_overs_per_innings * 6)
      : null;

  const candidateNextOver = active.completedOvers + 2;
  const nextOver =
    match.status !== "completed" && candidateNextOver <= match.total_overs_per_innings
      ? candidateNextOver
      : null;

  return {
    id: match.id,
    title: match.title,
    format: match.format,
    status: match.status,
    teamA: {
      id: match.team_a_id,
      name: match.team_a_name,
      shortName: match.team_a_short_name,
      score: ballsRes.rows.some((b) => b.innings === 1) ? formatScoreShort(inn1.runs, inn1.wickets) : "0/0",
      overs: inn1.overs
    },
    teamB: {
      id: match.team_b_id,
      name: match.team_b_name,
      shortName: match.team_b_short_name,
      score: match.current_innings >= 2 ? formatScoreShort(inn2.runs, inn2.wickets) : "—",
      overs: match.current_innings >= 2 ? inn2.overs : "—"
    },
    venue: match.venue,
    currentInnings: match.current_innings,
    battingTeamId: match.batting_team_id,
    bowlingTeamId: match.bowling_team_id,
    target: match.target,
    runRate: active.runRate,
    requiredRunRate,
    lastSeq: Number(match.last_seq),
    cycleNumber: match.cycle_number,
    totalOversPerInnings: match.total_overs_per_innings,
    completedOvers: active.completedOvers,
    currentOver: Math.min(active.currentOverNumber, match.total_overs_per_innings),
    nextOver,
    inningsSummary: match.innings_summary,
    isDemo: match.is_demo
  };
}

export function createMatchesRouter(pool: DbPool) {
  const router = Router();

  router.get("/", async (_req, res, next) => {
    try {
      const result = await pool.query<MatchRow>(
        "SELECT * FROM matches ORDER BY is_demo DESC, created_at ASC"
      );
      const matches = await Promise.all(result.rows.map((row) => buildMatchSummary(pool, row)));
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const result = await pool.query<MatchRow>("SELECT * FROM matches WHERE id = $1", [req.params.id]);
      const match = result.rows[0];
      if (!match) {
        sendError(res, 404, "MATCH_NOT_FOUND", `Match '${req.params.id}' was not found.`);
        return;
      }
      const summary = await buildMatchSummary(pool, match);
      res.json({ match: summary });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
