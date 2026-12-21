import bcrypt from "bcryptjs";
import type { DbPool } from "./pool.js";

export interface SeedOptions {
  adminEmail?: string;
  adminPassword?: string;
  adminName?: string;
  passwordHashRounds?: number;
}

const DEMO_PLAYERS = [
  // Team A: India (Demo)
  { id: "ind-1", teamId: "ind", name: "R. Sharma (Demo)", shortName: "R. Sharma", role: "batter", battingOrder: 1 },
  { id: "ind-2", teamId: "ind", name: "S. Gill (Demo)", shortName: "S. Gill", role: "batter", battingOrder: 2 },
  { id: "ind-3", teamId: "ind", name: "V. Kohli (Demo)", shortName: "V. Kohli", role: "batter", battingOrder: 3 },
  { id: "ind-4", teamId: "ind", name: "S. Yadav (Demo)", shortName: "S. Yadav", role: "batter", battingOrder: 4 },
  { id: "ind-5", teamId: "ind", name: "K. Rahul (Demo)", shortName: "K. Rahul", role: "wicketkeeper", battingOrder: 5 },
  { id: "ind-6", teamId: "ind", name: "H. Pandya (Demo)", shortName: "H. Pandya", role: "allrounder", battingOrder: 6 },
  { id: "ind-7", teamId: "ind", name: "R. Jadeja (Demo)", shortName: "R. Jadeja", role: "allrounder", battingOrder: 7 },
  { id: "ind-8", teamId: "ind", name: "K. Yadav (Demo)", shortName: "K. Yadav", role: "bowler", battingOrder: 8 },
  { id: "ind-9", teamId: "ind", name: "J. Bumrah (Demo)", shortName: "J. Bumrah", role: "bowler", battingOrder: 9 },
  { id: "ind-10", teamId: "ind", name: "M. Shami (Demo)", shortName: "M. Shami", role: "bowler", battingOrder: 10 },
  { id: "ind-11", teamId: "ind", name: "A. Singh (Demo)", shortName: "A. Singh", role: "bowler", battingOrder: 11 },

  // Team B: Australia (Demo)
  { id: "aus-1", teamId: "aus", name: "T. Head (Demo)", shortName: "T. Head", role: "batter", battingOrder: 1 },
  { id: "aus-2", teamId: "aus", name: "M. Marsh (Demo)", shortName: "M. Marsh", role: "allrounder", battingOrder: 2 },
  { id: "aus-3", teamId: "aus", name: "S. Smith (Demo)", shortName: "S. Smith", role: "batter", battingOrder: 3 },
  { id: "aus-4", teamId: "aus", name: "G. Maxwell (Demo)", shortName: "G. Maxwell", role: "allrounder", battingOrder: 4 },
  { id: "aus-5", teamId: "aus", name: "J. Inglis (Demo)", shortName: "J. Inglis", role: "wicketkeeper", battingOrder: 5 },
  { id: "aus-6", teamId: "aus", name: "M. Stoinis (Demo)", shortName: "M. Stoinis", role: "allrounder", battingOrder: 6 },
  { id: "aus-7", teamId: "aus", name: "T. David (Demo)", shortName: "T. David", role: "batter", battingOrder: 7 },
  { id: "aus-8", teamId: "aus", name: "P. Cummins (Demo)", shortName: "P. Cummins", role: "bowler", battingOrder: 8 },
  { id: "aus-9", teamId: "aus", name: "M. Starc (Demo)", shortName: "M. Starc", role: "bowler", battingOrder: 9 },
  { id: "aus-10", teamId: "aus", name: "A. Zampa (Demo)", shortName: "A. Zampa", role: "bowler", battingOrder: 10 },
  { id: "aus-11", teamId: "aus", name: "J. Hazlewood (Demo)", shortName: "J. Hazlewood", role: "bowler", battingOrder: 11 }
];

/**
 * Repeatable idempotent seed for the always-live `demo` match, players, and admin user.
 */
export async function seedDatabase(pool: DbPool, options: SeedOptions = {}): Promise<void> {
  // 1. Seed players
  for (const player of DEMO_PLAYERS) {
    await pool.query(
      `INSERT INTO players (id, team_id, name, short_name, role, batting_order)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         team_id = EXCLUDED.team_id,
         name = EXCLUDED.name,
         short_name = EXCLUDED.short_name,
         role = EXCLUDED.role,
         batting_order = EXCLUDED.batting_order`,
      [player.id, player.teamId, player.name, player.shortName, player.role, player.battingOrder]
    );
  }

  // 2. Seed always-live `demo` match (ID MUST be exactly `demo`)
  await pool.query(
    `INSERT INTO matches (
       id, title, format, status,
       team_a_id, team_b_id,
       team_a_name, team_b_name,
       team_a_short_name, team_b_short_name,
       venue, current_innings, batting_team_id, bowling_team_id,
       target, total_overs_per_innings, is_demo
     )
     VALUES (
       'demo', 'India vs Australia (Demo)', 'T20', 'live',
       'ind', 'aus',
       'India', 'Australia',
       'IND', 'AUS',
       'Krikbuzz Demo Arena', 1, 'ind', 'aus',
       NULL, 20, TRUE
     )
     ON CONFLICT (id) DO NOTHING`
  );

  // 3. Seed admin user safely from environment variables (never public signup)
  const adminEmail = options.adminEmail?.trim().toLowerCase();
  const adminPassword = options.adminPassword?.trim();
  const adminName = options.adminName?.trim() || "Krikbuzz Admin";
  const rounds = options.passwordHashRounds ?? 12;

  if (adminEmail && adminPassword && adminPassword !== "replace-before-running") {
    const hash = await bcrypt.hash(adminPassword, rounds);
    await pool.query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [adminEmail, hash, adminName]
    );
  }
}
