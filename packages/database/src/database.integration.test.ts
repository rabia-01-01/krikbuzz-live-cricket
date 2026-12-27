/**
 * Phase 2 — PostgreSQL Database Integrity, Constraints, Triggers & View Tests
 * Runs against live PostgreSQL when TEST_DATABASE_URL / DATABASE_URL is reachable.
 */
import { afterAll, describe, expect, it } from "vitest";
import { checkDatabaseHealth, createDatabasePool, runMigrations, seedDatabase, type DbPool } from "./index.js";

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

describe.skipIf(!dbReachable)("Phase 2: database schema, constraints, triggers & view", () => {
  afterAll(async () => {
    if (pool) await pool.end();
  });

  it("applies migrations cleanly and runs seed idempotently", async () => {
    await runMigrations(pool!);
    await seedDatabase(pool!);
    await seedDatabase(pool!);

    const demo = await pool!.query<{ id: string }>("SELECT id FROM matches WHERE id = 'demo'");
    expect(demo.rowCount).toBe(1);

    const players = await pool!.query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM players");
    expect(Number(players.rows[0]?.cnt)).toBe(22);
  });

  it("serializes concurrent runMigrations calls safely with an advisory lock", async () => {
    const results = await Promise.all([
      runMigrations(pool!),
      runMigrations(pool!),
      runMigrations(pool!)
    ]);
    for (const newlyApplied of results) {
      expect(Array.isArray(newlyApplied)).toBe(true);
    }
  });

  it("enforces all required tables, view, and UTC TIMESTAMPTZ columns", async () => {
    const tables = await pool!.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
    );
    const names = new Set(tables.rows.map((r) => r.tablename));
    for (const required of [
      "users",
      "matches",
      "players",
      "balls",
      "predictions",
      "prediction_over_results",
      "chat_messages",
      "ai_jobs",
      "outbox_events"
    ]) {
      expect(names.has(required)).toBe(true);
    }

    const view = await pool!.query("SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'v_innings_scorecard'");
    expect(view.rowCount).toBe(1);

    const tsCol = await pool!.query<{ data_type: string }>(
      `SELECT data_type FROM information_schema.columns
       WHERE table_name = 'balls' AND column_name = 'created_at'`
    );
    expect(tsCol.rows[0]?.data_type).toBe("timestamp with time zone");
  });

  it("rejects invalid users (unnormalized email, invalid role, duplicate email) and fires updated_at trigger", async () => {
    const email = `phase2-${Date.now()}@example.com`;

    // Unnormalized email rejected by chk_users_email_normalized
    await expect(
      pool!.query("INSERT INTO users (email, password_hash, name, role) VALUES ($1, 'hash', 'Fan', 'fan')", [
        email.toUpperCase()
      ])
    ).rejects.toThrow();

    // Invalid role rejected by CHECK
    await expect(
      pool!.query("INSERT INTO users (email, password_hash, name, role) VALUES ($1, 'hash', 'Fan', 'superadmin')", [
        email
      ])
    ).rejects.toThrow();

    // Short name rejected by chk_users_name_length
    await expect(
      pool!.query("INSERT INTO users (email, password_hash, name, role) VALUES ($1, 'hash', 'A', 'fan')", [email])
    ).rejects.toThrow();

    // Valid insert + duplicate email rejected + updated_at advances
    const created = await pool!.query<{ id: string; updated_at: Date }>(
      "INSERT INTO users (email, password_hash, name, role) VALUES ($1, 'hash', 'Phase Two Fan', 'fan') RETURNING id, updated_at",
      [email]
    );
    const userId = created.rows[0]!.id;
    const initialUpdated = created.rows[0]!.updated_at.getTime();

    await expect(
      pool!.query("INSERT INTO users (email, password_hash, name, role) VALUES ($1, 'hash', 'Dup Fan', 'fan')", [
        email
      ])
    ).rejects.toThrow();

    await new Promise((r) => setTimeout(r, 25));
    const updated = await pool!.query<{ updated_at: Date }>(
      "UPDATE users SET name = 'Phase Two Updated' WHERE id = $1 RETURNING updated_at",
      [userId]
    );
    expect(updated.rows[0]!.updated_at.getTime()).toBeGreaterThan(initialUpdated);

    await pool!.query("DELETE FROM users WHERE id = $1", [userId]);
  });

  it("rejects invalid balls (bad total_runs, legal wide, duplicate seq) and invalid prediction rows", async () => {
    const matchRes = await pool!.query<{ last_seq: string }>("SELECT last_seq FROM matches WHERE id = 'demo'");
    const nextSeq = Number(matchRes.rows[0]?.last_seq ?? 0) + 10000;

    // total_runs mismatch rejected
    await expect(
      pool!.query(
        `INSERT INTO balls (match_id, cycle_number, innings, seq, over_number, ball_in_over, batter_id, bowler_id, runs_batter, runs_extras, total_runs, is_legal)
         VALUES ('demo', 1, 1, $1, 1, 1, 'ind-1', 'aus-9', 4, 0, 5, TRUE)`,
        [nextSeq]
      )
    ).rejects.toThrow();

    // wide with is_legal = TRUE rejected
    await expect(
      pool!.query(
        `INSERT INTO balls (match_id, cycle_number, innings, seq, over_number, ball_in_over, batter_id, bowler_id, runs_batter, runs_extras, total_runs, extra_type, is_legal)
         VALUES ('demo', 1, 1, $1, 1, 1, 'ind-1', 'aus-9', 0, 1, 1, 'wide', TRUE)`,
        [nextSeq + 1]
      )
    ).rejects.toThrow();

    // duplicate (match_id, seq) rejected if seq 1 exists
    const existing = await pool!.query<{ seq: string }>("SELECT seq FROM balls WHERE match_id = 'demo' LIMIT 1");
    if (existing.rowCount && existing.rowCount > 0) {
      await expect(
        pool!.query(
          `INSERT INTO balls (match_id, cycle_number, innings, seq, over_number, ball_in_over, batter_id, bowler_id, runs_batter, runs_extras, total_runs, is_legal)
           VALUES ('demo', 1, 1, $1, 1, 1, 'ind-1', 'aus-9', 0, 0, 0, TRUE)`,
          [existing.rows[0]!.seq]
        )
      ).rejects.toThrow();
    }

    // Invalid FK on predictions rejected
    await expect(
      pool!.query(
        `INSERT INTO predictions (match_id, cycle_number, user_id, innings, over_number, bucket, points_awarded)
         VALUES ('demo', 1, gen_random_uuid(), 1, 1, '6-10', 0)`
      )
    ).rejects.toThrow();

    // Invalid points_awarded rejected
    const u = await pool!.query<{ id: string }>(
      "INSERT INTO users (email, password_hash, name, role) VALUES ($1, 'hash', 'Pred Test', 'fan') RETURNING id",
      [`pred-${Date.now()}@example.com`]
    );
    const uid = u.rows[0]!.id;
    await expect(
      pool!.query(
        `INSERT INTO predictions (match_id, cycle_number, user_id, innings, over_number, bucket, points_awarded)
         VALUES ('demo', 1, $1, 1, 99, '6-10', 7)`,
        [uid]
      )
    ).rejects.toThrow();
    await pool!.query("DELETE FROM users WHERE id = $1", [uid]);
  });

  it("matches v_innings_scorecard exactly against raw committed balls", async () => {
    const viewRes = await pool!.query<{
      cycle_number: number;
      innings: number;
      total_runs: string;
      wickets: string;
      legal_balls: string;
      overs_display: string;
    }>(
      `SELECT cycle_number, innings, total_runs, wickets, legal_balls, overs_display
       FROM v_innings_scorecard
       WHERE match_id = 'demo'
       ORDER BY cycle_number, innings`
    );

    for (const row of viewRes.rows) {
      const raw = await pool!.query<{
        total_runs: string;
        wickets: string;
        legal_balls: string;
      }>(
        `SELECT
           SUM(total_runs) AS total_runs,
           COUNT(*) FILTER (WHERE is_wicket = TRUE) AS wickets,
           COUNT(*) FILTER (WHERE is_legal = TRUE) AS legal_balls
         FROM balls
         WHERE match_id = 'demo' AND cycle_number = $1 AND innings = $2`,
        [row.cycle_number, row.innings]
      );
      const legal = Number(raw.rows[0]!.legal_balls);
      expect(row.total_runs).toBe(raw.rows[0]!.total_runs);
      expect(row.wickets).toBe(raw.rows[0]!.wickets);
      expect(row.legal_balls).toBe(raw.rows[0]!.legal_balls);
      expect(row.overs_display).toBe(`${Math.floor(legal / 6)}.${legal % 6}`);
    }
  });

  it("enables PostgreSQL RLS on all public tables and sets security_invoker on v_innings_scorecard", async () => {
    const rlsRes = await pool!.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
         AND c.relname IN ('users','matches','players','balls','predictions','prediction_over_results','chat_messages','ai_jobs','outbox_events','innings_summaries')`
    );
    expect(rlsRes.rows.length).toBe(10);
    for (const row of rlsRes.rows) {
      expect(row.relrowsecurity).toBe(true);
    }

    const viewOpts = await pool!.query<{ reloptions: string[] | null }>(
      `SELECT c.reloptions
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'v_innings_scorecard'`
    );
    expect(viewOpts.rows[0]?.reloptions).toContain("security_invoker=true");
  });
});
