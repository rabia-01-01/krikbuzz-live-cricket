import { createSeededRng } from "@krikbuzz/domain";
import { buildDeterministicCommentary } from "@krikbuzz/ai";
import type { BallDto, ExtraType, WsBallEvent, WsMatchStatusEvent } from "@krikbuzz/contracts";
import { withTransaction, type DbPool } from "@krikbuzz/database";
import {
  settleCompletedOverInTx,
  settlePendingCompletedOversInTx,
  voidIncompleteOverPredictionsInTx
} from "./settlement.js";

export interface SimulatorLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

interface GeneratedOutcome {
  runsBatter: number;
  runsExtras: number;
  totalRuns: number;
  extraType: ExtraType | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

const WICKET_TYPES = ["bowled", "caught", "lbw", "run_out", "stumped"] as const;

function pickOutcome(rng: () => number): GeneratedOutcome {
  const r = rng();
  if (r < 0.28) {
    return { runsBatter: 0, runsExtras: 0, totalRuns: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.57) {
    return { runsBatter: 1, runsExtras: 0, totalRuns: 1, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.69) {
    return { runsBatter: 2, runsExtras: 0, totalRuns: 2, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.72) {
    return { runsBatter: 3, runsExtras: 0, totalRuns: 3, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.83) {
    return { runsBatter: 4, runsExtras: 0, totalRuns: 4, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.89) {
    return { runsBatter: 6, runsExtras: 0, totalRuns: 6, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.925) {
    return { runsBatter: 0, runsExtras: 1, totalRuns: 1, extraType: "wide", isLegal: false, isWicket: false, wicketType: null };
  }
  if (r < 0.945) {
    const batRuns = rng() < 0.3 ? 4 : rng() < 0.5 ? 1 : 0;
    return { runsBatter: batRuns, runsExtras: 1, totalRuns: 1 + batRuns, extraType: "no_ball", isLegal: false, isWicket: false, wicketType: null };
  }
  if (r < 0.96) {
    const extraType: ExtraType = rng() < 0.5 ? "bye" : "leg_bye";
    return { runsBatter: 0, runsExtras: 1, totalRuns: 1, extraType, isLegal: true, isWicket: false, wicketType: null };
  }
  const wicketType = WICKET_TYPES[Math.floor(rng() * WICKET_TYPES.length)] ?? "bowled";
  return { runsBatter: 0, runsExtras: 0, totalRuns: 0, extraType: null, isLegal: true, isWicket: true, wicketType };
}

export interface SimulateResult {
  matchId: string;
  generated: BallDto[];
}

/**
 * Generates and persists `count` deliveries for a match using a single atomic pipeline:
 * 1. Row-level lock on `matches` (prevents duplicate/non-monotonic `seq` under concurrency)
 * 2. Computes legal balls, over number, ball_in_over, realistic batter/bowler
 * 3. Inserts immutable ball row
 * 4. Inserts transactional outbox event (`ball`) + async AI commentary job (`ai_jobs`)
 * 5. Settles completed over predictions when 6 legal balls are reached
 * 6. Transitions innings / loops demo match cleanly when innings completes
 */
export async function simulateDeliveries(
  pool: DbPool,
  matchId: string,
  count: number,
  seed?: string | number
): Promise<SimulateResult> {
  const rng = seed !== undefined && seed !== "" ? createSeededRng(seed) : Math.random;
  const generated: BallDto[] = [];

  for (let i = 0; i < count; i += 1) {
    const ball = await withTransaction(pool, async (client) => {
      const matchRes = await client.query<{
        id: string;
        status: string;
        team_a_id: string;
        team_b_id: string;
        current_innings: number;
        batting_team_id: string;
        bowling_team_id: string;
        target: number | null;
        total_overs_per_innings: number;
        last_seq: string;
        cycle_number: number;
        is_demo: boolean;
      }>("SELECT * FROM matches WHERE id = $1 FOR UPDATE", [matchId]);

      const match = matchRes.rows[0];
      if (!match) {
        throw Object.assign(new Error(`Match '${matchId}' not found.`), { code: "MATCH_NOT_FOUND" });
      }

      let cycleNumber = match.cycle_number;
      let innings = match.current_innings;
      let battingTeamId = match.batting_team_id;
      let bowlingTeamId = match.bowling_team_id;
      let target = match.target;
      const status = match.status;

      // If previous step left demo match completed, start a fresh cycle with monotonically increasing seq
      if (status === "completed") {
        if (match.is_demo) {
          cycleNumber += 1;
          innings = 1;
          battingTeamId = match.team_a_id;
          bowlingTeamId = match.team_b_id;
          target = null;
          await client.query(
            `UPDATE matches
             SET status = 'live', cycle_number = $2, current_innings = 1,
                 batting_team_id = $3, bowling_team_id = $4, target = NULL,
                 innings_summary = NULL, updated_at = NOW()
             WHERE id = $1`,
            [matchId, cycleNumber, battingTeamId, bowlingTeamId]
          );
          const statusEvt: WsMatchStatusEvent = {
            type: "match_status",
            matchId,
            status: "live",
            currentInnings: 1,
            target: null,
            summary: null
          };
          await client.query(
            `INSERT INTO outbox_events (match_id, event_type, payload) VALUES ($1, 'match_status', $2::jsonb)`,
            [matchId, JSON.stringify(statusEvt)]
          );
        } else {
          throw Object.assign(new Error("Match is already completed."), { code: "MATCH_COMPLETED" });
        }
      }

      const aggRes = await client.query<{
        legal_balls: string;
        wickets: string;
        total_runs: string;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE is_legal = TRUE) AS legal_balls,
           COUNT(*) FILTER (WHERE is_wicket = TRUE) AS wickets,
           COALESCE(SUM(total_runs), 0) AS total_runs
         FROM balls
         WHERE match_id = $1 AND cycle_number = $2 AND innings = $3`,
        [matchId, cycleNumber, innings]
      );

      const legalBallsBefore = Number(aggRes.rows[0]?.legal_balls ?? 0);
      const wicketsBefore = Number(aggRes.rows[0]?.wickets ?? 0);
      const runsBefore = Number(aggRes.rows[0]?.total_runs ?? 0);

      const overNumber = Math.floor(legalBallsBefore / 6) + 1;

      const rawInOverRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt
         FROM balls
         WHERE match_id = $1 AND cycle_number = $2 AND innings = $3 AND over_number = $4`,
        [matchId, cycleNumber, innings, overNumber]
      );
      const ballInOver = Number(rawInOverRes.rows[0]?.cnt ?? 0) + 1;

      // Load batting and bowling squads deterministically
      const battersRes = await client.query<{ id: string; name: string }>(
        "SELECT id, name FROM players WHERE team_id = $1 ORDER BY batting_order ASC",
        [battingTeamId]
      );
      const bowlersRes = await client.query<{ id: string; name: string }>(
        "SELECT id, name FROM players WHERE team_id = $1 ORDER BY batting_order DESC",
        [bowlingTeamId]
      );

      const batters = battersRes.rows;
      const bowlers = bowlersRes.rows;
      const batterIdx = Math.min(Math.max(0, batters.length - 1), wicketsBefore + (ballInOver % 2 === 0 ? 1 : 0));
      const bowlerIdx = (overNumber - 1) % Math.max(1, Math.min(5, bowlers.length));
      const batter = batters[batterIdx] ?? batters[0];
      const bowler = bowlers[bowlerIdx] ?? bowlers[0];

      if (!batter || !bowler) {
        throw Object.assign(new Error("Players are not seeded for this match."), { code: "MISSING_PLAYERS" });
      }

      const outcome = pickOutcome(rng);
      const nextSeq = Number(match.last_seq) + 1;
      const fallbackCommentary = buildDeterministicCommentary({
        innings,
        over: overNumber,
        ballInOver,
        runsBatter: outcome.runsBatter,
        runsExtras: outcome.runsExtras,
        totalRuns: outcome.totalRuns,
        extraType: outcome.extraType,
        isLegal: outcome.isLegal,
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType
      });

      const insertedRes = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO balls (
           match_id, cycle_number, innings, seq, over_number, ball_in_over,
           batter_id, bowler_id,
           runs_batter, runs_extras, total_runs, extra_type,
           is_legal, is_wicket, wicket_type, dismissed_player_id, commentary
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING id, created_at`,
        [
          matchId,
          cycleNumber,
          innings,
          nextSeq,
          overNumber,
          ballInOver,
          batter.id,
          bowler.id,
          outcome.runsBatter,
          outcome.runsExtras,
          outcome.totalRuns,
          outcome.extraType,
          outcome.isLegal,
          outcome.isWicket,
          outcome.wicketType,
          outcome.isWicket ? batter.id : null,
          fallbackCommentary
        ]
      );

      const row = insertedRes.rows[0]!;
      const createdAtIso = row.created_at.toISOString();

      await client.query(
        "UPDATE matches SET last_seq = $2, status = 'live', updated_at = NOW() WHERE id = $1",
        [matchId, nextSeq]
      );

      const ballDto: BallDto = {
        id: row.id,
        matchId,
        innings,
        seq: nextSeq,
        over: overNumber,
        ballInOver,
        batterId: batter.id,
        batterName: batter.name,
        bowlerId: bowler.id,
        bowlerName: bowler.name,
        runsBatter: outcome.runsBatter,
        runsExtras: outcome.runsExtras,
        totalRuns: outcome.totalRuns,
        extraType: outcome.extraType,
        isLegal: outcome.isLegal,
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType,
        dismissedPlayerId: outcome.isWicket ? batter.id : null,
        commentary: fallbackCommentary,
        createdAt: createdAtIso
      };

      // Transactional outbox: guarantees ball is persisted before broadcast
      const wsEvent: WsBallEvent = {
        type: "ball",
        matchId,
        seq: nextSeq,
        emittedAt: new Date().toISOString(),
        ball: {
          id: ballDto.id,
          innings: ballDto.innings,
          over: ballDto.over,
          ballInOver: ballDto.ballInOver,
          batterId: ballDto.batterId,
          batterName: ballDto.batterName,
          bowlerId: ballDto.bowlerId,
          bowlerName: ballDto.bowlerName,
          runsBatter: ballDto.runsBatter,
          runsExtras: ballDto.runsExtras,
          totalRuns: ballDto.totalRuns,
          extraType: ballDto.extraType,
          isLegal: ballDto.isLegal,
          isWicket: ballDto.isWicket,
          wicketType: ballDto.wicketType,
          dismissedPlayerId: ballDto.dismissedPlayerId,
          commentary: ballDto.commentary,
          createdAt: ballDto.createdAt
        }
      };

      await client.query(
        `INSERT INTO outbox_events (match_id, event_type, seq, payload)
         VALUES ($1, 'ball', $2, $3::jsonb)`,
        [matchId, nextSeq, JSON.stringify(wsEvent)]
      );

      // Enqueue async AI commentary job (never blocks ball delivery)
      await client.query(
        `INSERT INTO ai_jobs (match_id, ball_id, job_type, status)
         VALUES ($1, $2, 'commentary', 'pending')`,
        [matchId, ballDto.id]
      );

      // Emit prediction lock notification when the first ball of an over commits
      if (ballInOver === 1) {
        const lockCountRes = await client.query<{ cnt: string }>(
          `SELECT COUNT(*) AS cnt FROM predictions
           WHERE match_id = $1 AND cycle_number = $2 AND innings = $3 AND over_number = $4 AND status = 'pending'`,
          [matchId, cycleNumber, innings, overNumber]
        );
        const lockedCount = Number(lockCountRes.rows[0]?.cnt ?? 0);
        if (lockedCount > 0) {
          await client.query(
            `INSERT INTO outbox_events (match_id, event_type, payload)
             VALUES ($1, 'prediction_update', $2::jsonb)`,
            [
              matchId,
              JSON.stringify({
                type: "prediction_update",
                matchId,
                cycleNumber,
                innings,
                over: overNumber,
                totalRuns: 0,
                winningBucket: "0-5",
                settledCount: lockedCount,
                locked: true
              })
            ]
          );
        }
      }

      // Check if over just completed (strictly 6 legal balls)
      const legalBallsAfter = legalBallsBefore + (outcome.isLegal ? 1 : 0);
      const wicketsAfter = wicketsBefore + (outcome.isWicket ? 1 : 0);
      const runsAfter = runsBefore + outcome.totalRuns;

      if (outcome.isLegal && legalBallsAfter % 6 === 0) {
        await settleCompletedOverInTx(client, matchId, cycleNumber, innings, overNumber);
      }

      // Check innings completion
      const maxLegalBalls = match.total_overs_per_innings * 6;
      const chasedTarget = innings === 2 && target !== null && runsAfter >= target;
      const inningsDone = legalBallsAfter >= maxLegalBalls || wicketsAfter >= 10 || chasedTarget;

      if (inningsDone) {
        if (legalBallsAfter % 6 !== 0) {
          await voidIncompleteOverPredictionsInTx(client, matchId, cycleNumber, innings);
        }

        if (innings === 1) {
          const newTarget = runsAfter + 1;
          const summary = `Innings 1 finished at ${runsAfter}/${wicketsAfter} (${Math.floor(legalBallsAfter / 6)}.${legalBallsAfter % 6} overs). Target set: ${newTarget}.`;
          await client.query(
            `UPDATE matches
             SET current_innings = 2, batting_team_id = $2, bowling_team_id = $3,
                 target = $4, innings_summary = $5, updated_at = NOW()
             WHERE id = $1`,
            [matchId, bowlingTeamId, battingTeamId, newTarget, summary]
          );
          const statusEvt: WsMatchStatusEvent = {
            type: "match_status",
            matchId,
            status: "live",
            currentInnings: 2,
            target: newTarget,
            summary
          };
          await client.query(
            `INSERT INTO outbox_events (match_id, event_type, payload) VALUES ($1, 'match_status', $2::jsonb)`,
            [matchId, JSON.stringify(statusEvt)]
          );
        } else {
          const summary = chasedTarget
            ? `Chase complete at ${runsAfter}/${wicketsAfter}! Match cycle ${cycleNumber} concluded.`
            : `Innings 2 finished at ${runsAfter}/${wicketsAfter}. Match cycle ${cycleNumber} concluded.`;
          await client.query(
            `UPDATE matches SET status = 'completed', innings_summary = $2, updated_at = NOW() WHERE id = $1`,
            [matchId, summary]
          );
          const statusEvt: WsMatchStatusEvent = {
            type: "match_status",
            matchId,
            status: "completed",
            currentInnings: innings,
            target,
            summary
          };
          await client.query(
            `INSERT INTO outbox_events (match_id, event_type, payload) VALUES ($1, 'match_status', $2::jsonb)`,
            [matchId, JSON.stringify(statusEvt)]
          );
        }
      }

      return ballDto;
    });

    generated.push(ball);
  }

  return { matchId, generated };
}

/**
 * Advisory lock key for the `demo` simulator so multiple API/worker instances
 * never emit duplicate deliveries.
 */
const DEMO_LOCK_KEY_1 = 918273;
const DEMO_LOCK_KEY_2 = 645129;

export interface DemoSimulatorHandle {
  isRunning(): boolean;
  isLeader(): boolean;
  getIntervalMs(): number;
  getLastGeneratedSeq(): number;
  pause(): void;
  resume(): void;
  stop(): Promise<void>;
}

export function startDemoSimulator(options: {
  pool: DbPool;
  intervalMs: number;
  seed?: string;
  logger: SimulatorLogger;
}): DemoSimulatorHandle {
  const safeInterval = Math.max(500, Math.min(3000, options.intervalMs));
  let timer: NodeJS.Timeout | null = null;
  let running = true;
  let paused = false;
  let isLeader = false;
  let lastGeneratedSeq = 0;
  let ticking = false;

  const tick = async () => {
    if (!running || paused || ticking) return;
    ticking = true;

    const client = await options.pool.connect();
    try {
      const lockRes = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock($1, $2) AS locked",
        [DEMO_LOCK_KEY_1, DEMO_LOCK_KEY_2]
      );
      isLeader = Boolean(lockRes.rows[0]?.locked);
      if (!isLeader) {
        return;
      }

      // Check persisted pause flag so admin pause/resume works across separate API/worker processes
      const pauseRes = await client.query<{ simulator_paused: boolean }>(
        "SELECT simulator_paused FROM matches WHERE id = 'demo'"
      );
      if (pauseRes.rows[0]?.simulator_paused) {
        return;
      }

      const result = await simulateDeliveries(options.pool, "demo", 1, options.seed);
      // Restart-safe catch-up: ensure no completed over ever leaves predictions Pending
      await withTransaction(options.pool, (c) => settlePendingCompletedOversInTx(c, "demo"));
      const latest = result.generated[result.generated.length - 1];
      if (latest) {
        lastGeneratedSeq = latest.seq;
        options.logger.info("Simulator emitted ball", { matchId: "demo", seq: latest.seq });
      }
    } catch (err) {
      options.logger.error("Simulator tick failed", { error: String(err) });
    } finally {
      if (isLeader) {
        try {
          await client.query("SELECT pg_advisory_unlock($1, $2)", [DEMO_LOCK_KEY_1, DEMO_LOCK_KEY_2]);
        } catch {
          // ignore
        }
      }
      client.release();
      ticking = false;
    }
  };

  timer = setInterval(() => {
    void tick();
  }, safeInterval);
  options.logger.info("Demo simulator started", { intervalMs: safeInterval });

  return {
    isRunning: () => running && !paused,
    isLeader: () => isLeader,
    getIntervalMs: () => safeInterval,
    getLastGeneratedSeq: () => lastGeneratedSeq,
    pause: () => {
      paused = true;
      options.logger.info("Demo simulator paused");
    },
    resume: () => {
      paused = false;
      options.logger.info("Demo simulator resumed");
    },
    stop: async () => {
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      options.logger.info("Demo simulator stopped");
    }
  };
}
