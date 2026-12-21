import type { MatchFactPayload } from "@krikbuzz/ai";
import type { DbPool } from "@krikbuzz/database";
import { computeInningsScore } from "@krikbuzz/domain";
import { detectAskIntent } from "./intent.js";

/**
 * Stage 1: Retrieve authoritative facts from PostgreSQL using parameterized queries only.
 */
export async function retrieveMatchFacts(
  pool: DbPool,
  matchId: string,
  question: string
): Promise<MatchFactPayload | null> {
  const intent = detectAskIntent(question);
  if (intent === "unsupported") return null;

  const matchRes = await pool.query<{
    id: string;
    cycle_number: number;
    current_innings: number;
    team_a_name: string;
    team_b_name: string;
    batting_team_id: string;
    team_a_id: string;
  }>(
    `SELECT id, cycle_number, current_innings, team_a_name, team_b_name, batting_team_id, team_a_id
     FROM matches WHERE id = $1`,
    [matchId]
  );
  const match = matchRes.rows[0];
  if (!match) return null;

  const battingTeamName =
    match.batting_team_id === match.team_a_id ? match.team_a_name : match.team_b_name;

  const ballsRes = await pool.query<{
    seq: string;
    over_number: number;
    ball_in_over: number;
    runs_batter: number;
    runs_extras: number;
    total_runs: number;
    extra_type: string | null;
    is_legal: boolean;
    is_wicket: boolean;
    wicket_type: string | null;
    batter_name: string;
  }>(
    `SELECT b.seq, b.over_number, b.ball_in_over, b.runs_batter, b.runs_extras, b.total_runs,
            b.extra_type, b.is_legal, b.is_wicket, b.wicket_type, p.name AS batter_name
     FROM balls b
     INNER JOIN players p ON p.id = b.batter_id
     WHERE b.match_id = $1 AND b.cycle_number = $2 AND b.innings = $3
     ORDER BY b.seq ASC`,
    [matchId, match.cycle_number, match.current_innings]
  );

  if (ballsRes.rows.length === 0) {
    return {
      matchId,
      innings: match.current_innings,
      intent,
      facts: { status: "no_deliveries_yet", battingTeam: battingTeamName },
      deterministicAnswer: `${battingTeamName} have not faced any deliveries yet in innings ${match.current_innings}.`,
      numericValues: [match.current_innings, 0],
      source: "postgresql balls table"
    };
  }

  const score = computeInningsScore(
    ballsRes.rows.map((b) => ({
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

  if (intent === "top_scorer") {
    const runsByBatter = new Map<string, number>();
    for (const b of ballsRes.rows) {
      runsByBatter.set(b.batter_name, (runsByBatter.get(b.batter_name) ?? 0) + b.runs_batter);
    }
    const [topName, topRuns] = Array.from(runsByBatter.entries()).sort((a, b) => b[1] - a[1])[0]!;
    return {
      matchId,
      innings: match.current_innings,
      intent,
      facts: { topScorer: { player: topName, runs: topRuns }, innings: match.current_innings },
      deterministicAnswer: `The top scorer in innings ${match.current_innings} is ${topName} with ${topRuns} run${topRuns === 1 ? "" : "s"}.`,
      numericValues: [match.current_innings, topRuns],
      source: "postgresql balls table"
    };
  }

  if (intent === "wickets") {
    return {
      matchId,
      innings: match.current_innings,
      intent,
      facts: { wickets: score.wickets, battingTeam: battingTeamName, overs: score.overs },
      deterministicAnswer: `${score.wickets} wicket${score.wickets === 1 ? " has" : "s have"} fallen in innings ${match.current_innings} (${battingTeamName} at ${score.runs}/${score.wickets} in ${score.overs} overs).`,
      numericValues: [score.wickets, match.current_innings, score.runs, Number(score.overs)],
      source: "postgresql balls table"
    };
  }

  if (intent === "current_over") {
    return {
      matchId,
      innings: match.current_innings,
      intent,
      facts: { currentOvers: score.overs, legalBalls: score.legalBalls, innings: match.current_innings },
      deterministicAnswer: `Innings ${match.current_innings} is currently at ${score.overs} overs (${score.legalBalls} legal balls bowled).`,
      numericValues: [match.current_innings, Number(score.overs), score.legalBalls],
      source: "postgresql balls table"
    };
  }

  if (intent === "last_ball") {
    const last = ballsRes.rows[ballsRes.rows.length - 1]!;
    const notation = `${Math.max(0, last.over_number - 1)}.${last.ball_in_over}`;
    const detail = last.is_wicket
      ? `a wicket (${last.wicket_type || "out"})`
      : last.extra_type
        ? `${last.extra_type.replace(/_/g, " ")} for ${last.total_runs} run${last.total_runs === 1 ? "" : "s"}`
        : `${last.total_runs} run${last.total_runs === 1 ? "" : "s"}`;
    return {
      matchId,
      innings: match.current_innings,
      intent,
      facts: {
        lastBall: {
          seq: Number(last.seq),
          over: last.over_number,
          ballInOver: last.ball_in_over,
          batter: last.batter_name,
          totalRuns: last.total_runs,
          extraType: last.extra_type,
          isWicket: last.is_wicket
        }
      },
      deterministicAnswer: `The last delivery (seq ${last.seq}, over ${notation}) to ${last.batter_name} resulted in ${detail}.`,
      numericValues: [Number(last.seq), Number(notation), last.total_runs],
      source: "postgresql balls table"
    };
  }

  return {
    matchId,
    innings: match.current_innings,
    intent: "team_total",
    facts: {
      battingTeam: battingTeamName,
      runs: score.runs,
      wickets: score.wickets,
      overs: score.overs,
      runRate: score.runRate
    },
    deterministicAnswer: `${battingTeamName} are ${score.runs}/${score.wickets} after ${score.overs} overs (run rate ${score.runRate}).`,
    numericValues: [score.runs, score.wickets, Number(score.overs), Number(score.runRate)],
    source: "postgresql balls table"
  };
}
