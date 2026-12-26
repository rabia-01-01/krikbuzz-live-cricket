/**
 * Phase 3 — Match Engine, Simulator, Leader Lock & Innings Transition Tests
 * Runs against live PostgreSQL when TEST_DATABASE_URL / DATABASE_URL is reachable.
 * Uses an isolated temporary match ID so the live `demo` match is never mutated.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDatabaseHealth, createDatabasePool, seedDatabase, type DbPool } from "@krikbuzz/database";
import { computeInningsScore } from "@krikbuzz/domain";
import { simulateDeliveries } from "./simulator.js";

// Strictly use TEST_DATABASE_URL so integration tests never mutate the dev database.
const dbUrl = process.env.TEST_DATABASE_URL;
let pool: DbPool | null = null;
let dbReachable = false;

if (dbUrl) {
  const probe = createDatabasePool(dbUrl);
  dbReachable = await checkDatabaseHealth(probe);
  if (dbReachable) pool = probe;
  else await probe.end().catch(() => {});
}

describe.skipIf(!dbReachable)("Phase 3: cricket engine, leader lock & demo lifecycle", () => {
  const testMatchId = `phase3-${Date.now()}`;

  beforeAll(async () => {
    await seedDatabase(pool!);
    await pool!.query(
      `INSERT INTO matches (
         id, title, format, status,
         team_a_id, team_b_id, team_a_name, team_b_name,
         team_a_short_name, team_b_short_name,
         venue, current_innings, batting_team_id, bowling_team_id,
         target, total_overs_per_innings, is_demo
       )
       VALUES (
         $1, 'Phase 3 Test Match', 'T20', 'live',
         'ind', 'aus', 'India', 'Australia', 'IND', 'AUS',
         'Test Arena', 1, 'ind', 'aus', NULL, 1, TRUE
       )`,
      [testMatchId]
    );
  });

  afterAll(async () => {
    if (pool) {
      await pool.query("DELETE FROM matches WHERE id = $1", [testMatchId]);
      await pool.end();
    }
  });

  it("enforces exclusive PostgreSQL advisory lock so only one simulator leader runs", async () => {
    const c1 = await pool!.connect();
    const c2 = await pool!.connect();
    try {
      const k1 = 918273;
      const k2 = 645129;

      const r1 = await c1.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1, $2) AS locked", [k1, k2]);
      expect(r1.rows[0]?.locked).toBe(true);

      const r2 = await c2.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1, $2) AS locked", [k1, k2]);
      expect(r2.rows[0]?.locked).toBe(false);

      await c1.query("SELECT pg_advisory_unlock($1, $2)", [k1, k2]);

      const r3 = await c2.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1, $2) AS locked", [k1, k2]);
      expect(r3.rows[0]?.locked).toBe(true);
      await c2.query("SELECT pg_advisory_unlock($1, $2)", [k1, k2]);
    } finally {
      c1.release();
      c2.release();
    }
  });

  it("allocates strictly unique contiguous sequences under concurrent simulateDeliveries calls", async () => {
    const [a, b, c] = await Promise.all([
      simulateDeliveries(pool!, testMatchId, 1, "seed-a"),
      simulateDeliveries(pool!, testMatchId, 1, "seed-b"),
      simulateDeliveries(pool!, testMatchId, 1, "seed-c")
    ]);

    const seqs = [a.generated[0]!.seq, b.generated[0]!.seq, c.generated[0]!.seq].sort((x, y) => x - y);
    expect(seqs).toEqual([1, 2, 3]);

    // Check batter + extras = totalRuns and legal flag matches extra type
    for (const ball of [...a.generated, ...b.generated, ...c.generated]) {
      expect(ball.totalRuns).toBe(ball.runsBatter + ball.runsExtras);
      if (ball.extraType === "wide" || ball.extraType === "no_ball") {
        expect(ball.isLegal).toBe(false);
      }
    }
  });

  it("transitions innings 1 -> innings 2 -> completed -> cycle 2 with monotonic seq", async () => {
    let seenInnings2 = false;
    let seenCompleted = false;
    let seenCycle2 = false;
    let prevSeq = 3;

    // 1-over innings test match needs at most ~40 deliveries even with extras
    for (let i = 0; i < 45 && !seenCycle2; i += 1) {
      const { generated } = await simulateDeliveries(pool!, testMatchId, 1, `cycle-step-${i}`);
      const ball = generated[0]!;
      expect(ball.seq).toBe(prevSeq + 1);
      prevSeq = ball.seq;

      const state = await pool!.query<{
        status: string;
        current_innings: number;
        target: number | null;
        cycle_number: number;
      }>("SELECT status, current_innings, target, cycle_number FROM matches WHERE id = $1", [testMatchId]);
      const row = state.rows[0]!;

      if (row.current_innings === 2 && !seenInnings2) {
        seenInnings2 = true;
        expect(row.target).toBeGreaterThanOrEqual(1);
      }
      if (row.status === "completed") {
        seenCompleted = true;
      }
      if (row.cycle_number === 2) {
        seenCycle2 = true;
        expect(row.current_innings).toBe(1);
        expect(row.target).toBeNull();
      }
    }

    expect(seenInnings2).toBe(true);
    expect(seenCompleted).toBe(true);
    expect(seenCycle2).toBe(true);
  });

  it("matches domain computeInningsScore against persisted cycle 1 innings 1 deliveries", async () => {
    const rows = await pool!.query<{
      runs_batter: number;
      runs_extras: number;
      total_runs: number;
      extra_type: string | null;
      is_legal: boolean;
      is_wicket: boolean;
      over_number: number;
      ball_in_over: number;
    }>(
      `SELECT runs_batter, runs_extras, total_runs, extra_type, is_legal, is_wicket, over_number, ball_in_over
       FROM balls
       WHERE match_id = $1 AND cycle_number = 1 AND innings = 1
       ORDER BY seq ASC`,
      [testMatchId]
    );

    const computed = computeInningsScore(
      rows.rows.map((r) => ({
        runsBatter: r.runs_batter,
        runsExtras: r.runs_extras,
        totalRuns: r.total_runs,
        extraType: r.extra_type,
        isLegal: r.is_legal,
        isWicket: r.is_wicket,
        over: r.over_number,
        ballInOver: r.ball_in_over
      }))
    );

    const view = await pool!.query<{
      total_runs: string;
      wickets: string;
      legal_balls: string;
      overs_display: string;
    }>(
      `SELECT total_runs, wickets, legal_balls, overs_display
       FROM v_innings_scorecard
       WHERE match_id = $1 AND cycle_number = 1 AND innings = 1`,
      [testMatchId]
    );

    expect(Number(view.rows[0]!.total_runs)).toBe(computed.runs);
    expect(Number(view.rows[0]!.wickets)).toBe(computed.wickets);
    expect(Number(view.rows[0]!.legal_balls)).toBe(computed.legalBalls);
    expect(view.rows[0]!.overs_display).toBe(computed.overs);
  });
});
