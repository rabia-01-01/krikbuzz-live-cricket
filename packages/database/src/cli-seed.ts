import "dotenv/config";
import { createDatabasePool } from "./pool.js";
import { runMigrations } from "./migrate.js";
import { seedDatabase } from "./seed.js";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required to run seed.");
  process.exit(1);
}

const pool = createDatabasePool(url);
try {
  await runMigrations(pool);
  await seedDatabase(pool, {
    adminEmail: process.env.ADMIN_EMAIL,
    adminPassword: process.env.ADMIN_PASSWORD,
    adminName: process.env.ADMIN_NAME,
    passwordHashRounds: Number(process.env.PASSWORD_HASH_ROUNDS ?? 12)
  });
  console.log("Seed completed successfully.");
} finally {
  await pool.end();
}
