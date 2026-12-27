import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DbPool } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, "..", "migrations");
// Arbitrary stable 32-bit lock key serializing concurrent startups (api + worker replicas)
const MIGRATION_LOCK_ID = 724910021;

export async function runMigrations(pool: DbPool): Promise<string[]> {
  const lockClient = await pool.connect();
  try {
    await lockClient.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);

    await lockClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const files = (await fs.readdir(MIGRATIONS_DIR))
      .filter((file) => file.endsWith(".sql"))
      .sort();

    const appliedRes = await lockClient.query<{ filename: string }>(
      "SELECT filename FROM schema_migrations"
    );
    const applied = new Set(appliedRes.rows.map((row) => row.filename));

    const newlyApplied: string[] = [];
    for (const filename of files) {
      if (applied.has(filename)) continue;
      const fullPath = path.join(MIGRATIONS_DIR, filename);
      const sql = await fs.readFile(fullPath, "utf8");

      try {
        await lockClient.query("BEGIN");
        await lockClient.query(sql);
        await lockClient.query(
          "INSERT INTO schema_migrations (filename) VALUES ($1)",
          [filename]
        );
        await lockClient.query("COMMIT");
        newlyApplied.push(filename);
      } catch (err) {
        try {
          await lockClient.query("ROLLBACK");
        } catch {
          // ignore rollback failure if connection dropped
        }
        throw err;
      }
    }

    return newlyApplied;
  } finally {
    try {
      await lockClient.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]);
    } catch {
      // session lock is also released automatically when the connection closes
    }
    lockClient.release();
  }
}
