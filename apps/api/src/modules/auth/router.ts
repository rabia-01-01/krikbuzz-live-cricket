import bcrypt from "bcryptjs";
import { Router } from "express";
import { LoginRequestSchema, SignupRequestSchema, type AuthResponse } from "@krikbuzz/contracts";
import type { DbPool } from "@krikbuzz/database";
import type { AppConfig } from "../../config/env.js";
import { createRequireAuth, signAuthToken } from "../../middleware/auth.js";
import { sendError } from "../../middleware/errors.js";

export function createAuthRouter(pool: DbPool, config: AppConfig) {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtSecret, config.jwtPreviousSecret);

  router.post("/signup", async (req, res, next) => {
    try {
      const parsed = SignupRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid signup payload.");
        return;
      }

      const { email, password, name } = parsed.data;
      const passwordHash = await bcrypt.hash(password, config.passwordHashRounds);

      // Always force role = 'fan' regardless of client payload
      let inserted;
      try {
        inserted = await pool.query<{ id: string; email: string; name: string; role: "fan" | "admin" }>(
          `INSERT INTO users (email, password_hash, name, role)
           VALUES ($1, $2, $3, 'fan')
           RETURNING id, email, name, role`,
          [email, passwordHash, name]
        );
      } catch (err: unknown) {
        if (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "23505") {
          sendError(res, 409, "EMAIL_EXISTS", "An account with this email already exists.");
          return;
        }
        throw err;
      }

      const user = inserted.rows[0]!;
      const token = signAuthToken(user, config.jwtSecret, config.jwtExpiresIn);
      const body: AuthResponse = { token, user };
      res.status(201).json(body);
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const parsed = LoginRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid login payload.");
        return;
      }

      const { email, password } = parsed.data;
      const found = await pool.query<{
        id: string;
        email: string;
        password_hash: string;
        name: string;
        role: "fan" | "admin";
      }>("SELECT id, email, password_hash, name, role FROM users WHERE email = $1", [email]);

      const userRow = found.rows[0];
      // Do not leak whether email exists
      if (!userRow) {
        sendError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password.");
        return;
      }

      const matches = await bcrypt.compare(password, userRow.password_hash);
      if (!matches) {
        sendError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password.");
        return;
      }

      const user = {
        id: userRow.id,
        email: userRow.email,
        name: userRow.name,
        role: userRow.role
      };
      const token = signAuthToken(user, config.jwtSecret, config.jwtExpiresIn);
      const body: AuthResponse = { token, user };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth, async (req, res, next) => {
    try {
      const found = await pool.query<{
        id: string;
        email: string;
        name: string;
        role: "fan" | "admin";
      }>("SELECT id, email, name, role FROM users WHERE id = $1", [req.auth!.userId]);

      const user = found.rows[0];
      if (!user) {
        sendError(res, 401, "INVALID_TOKEN", "User no longer exists.");
        return;
      }
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
