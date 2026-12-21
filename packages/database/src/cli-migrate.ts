import "dotenv/config";
import { createDatabasePool } from "./pool.js";
import { runMigrations } from "./migrate.js";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required to run migrations.");
  process.exit(1);
}

const pool = createDatabasePool(url);
try {
  const applied = await runMigrations(pool);
  console.log(
    applied.length > 0
      ? `Applied migrations: ${applied.join(", ")}`
      : "No new migrations to apply."
  );
} finally {
  await pool.end();
}
