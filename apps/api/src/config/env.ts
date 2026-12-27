import { z } from "zod";

const PLACEHOLDER_PATTERN = /(replace-with|change-me|replace-before-running|your[-_ ]?api[-_ ]?key|example-secret)/i;

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z
    .preprocess(
      (val) => (val === undefined ? 4000 : typeof val === "string" ? val.trim() : val),
      z.union([
        z
          .string()
          .min(1, "PORT cannot be empty; provide an integer between 1 and 65535")
          .regex(/^\d+$/, "PORT must be an integer between 1 and 65535")
          .transform(Number),
        z.number()
      ])
    )
    .pipe(
      z
        .number()
        .int("PORT must be an integer between 1 and 65535")
        .min(1, "PORT must be between 1 and 65535")
        .max(65535, "PORT must be between 1 and 65535")
    ),
  WEB_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine(
      (v) => v.startsWith("postgres://") || v.startsWith("postgresql://"),
      "DATABASE_URL must start with postgres:// or postgresql://"
    ),
  REDIS_URL: z
    .string()
    .optional()
    .refine(
      (v) => !v || v.trim() === "" || v.startsWith("redis://") || v.startsWith("rediss://"),
      "REDIS_URL must start with redis:// or rediss://"
    ),
  JWT_SECRET: z.string().optional(),
  JWT_PREVIOUS_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().min(1).default("1d"),
  PASSWORD_HASH_ROUNDS: z.coerce.number().int().min(4).max(14).default(12),
  AI_PROVIDER: z.enum(["gemini", "groq", "openrouter", "none"]).default("none"),
  AI_API_KEY: z.string().optional(),
  AI_API_KEY_FALLBACK: z.string().optional(),
  AI_MODEL: z.string().optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(20000).default(5000),
  AI_COMMENTARY_ENABLED: z.string().default("true"),
  AI_MODERATION_ENABLED: z.string().default("true"),
  AI_ASK_ENABLED: z.string().default("true"),
  SIMULATOR_ENABLED: z.string().default("true"),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  SIMULATOR_SEED: z.string().optional(),
  EMBED_WORKER: z.string().default("true"),
  ADMIN_EMAIL: z.string().email().optional().or(z.literal("")),
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_NAME: z.string().optional(),
  RATE_LIMIT_CHAT_MAX: z.coerce.number().int().min(1).max(100).default(5),
  RATE_LIMIT_CHAT_WINDOW_MS: z.coerce.number().int().min(1000).max(60000).default(10000)
});

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  webOrigins: string[];
  databaseUrl: string;
  redisUrl?: string;
  jwtSecret: string;
  jwtPreviousSecret?: string;
  jwtExpiresIn: string;
  passwordHashRounds: number;
  aiProvider: "gemini" | "groq" | "openrouter" | "none";
  aiApiKey?: string;
  aiApiKeyFallback?: string;
  aiApiKeys: string[];
  aiModel?: string;
  aiTimeoutMs: number;
  aiCommentaryEnabled: boolean;
  aiModerationEnabled: boolean;
  aiAskEnabled: boolean;
  simulatorEnabled: boolean;
  simulatorIntervalMs: number;
  simulatorSeed?: string;
  embedWorker: boolean;
  adminEmail?: string;
  adminPassword?: string;
  adminName?: string;
  chatRateLimitMax: number;
  chatRateLimitWindowMs: number;
}

export class ConfigValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "ConfigValidationError";
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  const issues: string[] = [];

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push(`${issue.path.join(".") || "env"}: ${issue.message}`);
    }
    throw new ConfigValidationError(issues);
  }

  const data = parsed.data;
  const jwtSecret = data.JWT_SECRET?.trim() || "";
  const jwtPreviousSecret = data.JWT_PREVIOUS_SECRET?.trim() || undefined;

  if (data.NODE_ENV === "production") {
    if (!jwtSecret || jwtSecret.length < 32) {
      issues.push("JWT_SECRET: Must be set and at least 32 characters in production.");
    } else if (PLACEHOLDER_PATTERN.test(jwtSecret)) {
      issues.push("JWT_SECRET: Placeholder value is not allowed in production.");
    }
    if (data.ADMIN_PASSWORD && PLACEHOLDER_PATTERN.test(data.ADMIN_PASSWORD)) {
      issues.push("ADMIN_PASSWORD: Placeholder value is not allowed in production.");
    }
    if (data.ADMIN_PASSWORD && data.ADMIN_PASSWORD.length < 12) {
      issues.push("ADMIN_PASSWORD: Must be at least 12 characters when set in production.");
    }
  } else if (jwtSecret && jwtSecret.length < 16) {
    issues.push("JWT_SECRET: Must be at least 16 characters when provided.");
  }

  if (issues.length > 0) {
    throw new ConfigValidationError(issues);
  }

  const primaryKey = data.AI_API_KEY?.trim();
  const fallbackKey = data.AI_API_KEY_FALLBACK?.trim();
  const aiApiKeys = [primaryKey, fallbackKey].filter(
    (k): k is string => Boolean(k) && !PLACEHOLDER_PATTERN.test(k!)
  );

  const adminPassword = data.ADMIN_PASSWORD?.trim();
  const safeAdminPassword =
    adminPassword && !PLACEHOLDER_PATTERN.test(adminPassword) ? adminPassword : undefined;

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    webOrigins: data.WEB_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean),
    databaseUrl: data.DATABASE_URL,
    redisUrl: data.REDIS_URL?.trim() || undefined,
    jwtSecret: jwtSecret || "dev-only-insecure-secret-change-in-production",
    jwtPreviousSecret,
    jwtExpiresIn: data.JWT_EXPIRES_IN,
    passwordHashRounds: data.PASSWORD_HASH_ROUNDS,
    aiProvider: data.AI_PROVIDER,
    aiApiKey: aiApiKeys[0],
    aiApiKeyFallback: aiApiKeys[1],
    aiApiKeys,
    aiModel: data.AI_MODEL?.trim() || undefined,
    aiTimeoutMs: data.AI_TIMEOUT_MS,
    aiCommentaryEnabled: data.AI_COMMENTARY_ENABLED !== "false",
    aiModerationEnabled: data.AI_MODERATION_ENABLED !== "false",
    aiAskEnabled: data.AI_ASK_ENABLED !== "false",
    simulatorEnabled: data.SIMULATOR_ENABLED !== "false",
    simulatorIntervalMs: data.SIMULATOR_INTERVAL_MS,
    simulatorSeed: data.SIMULATOR_SEED?.trim() || undefined,
    embedWorker: data.EMBED_WORKER !== "false",
    adminEmail: data.ADMIN_EMAIL?.trim() || undefined,
    adminPassword: safeAdminPassword,
    adminName: data.ADMIN_NAME?.trim() || undefined,
    chatRateLimitMax: data.RATE_LIMIT_CHAT_MAX,
    chatRateLimitWindowMs: data.RATE_LIMIT_CHAT_WINDOW_MS
  };
}

/**
 * Safe diagnostic snapshot containing ZERO secrets (safe for startup logs / admin view).
 */
export function createConfigSummary(config: AppConfig) {
  return {
    nodeEnv: config.nodeEnv,
    port: config.port,
    databaseConfigured: Boolean(config.databaseUrl),
    redisConfigured: Boolean(config.redisUrl),
    jwtRotationActive: Boolean(config.jwtPreviousSecret),
    aiProvider: config.aiProvider,
    aiKeysConfigured: config.aiApiKeys.length,
    aiMode: config.aiApiKeys.length > 0 && config.aiProvider !== "none" ? "live" : "fallback_deterministic",
    embedWorker: config.embedWorker,
    simulatorEnabled: config.simulatorEnabled
  };
}
