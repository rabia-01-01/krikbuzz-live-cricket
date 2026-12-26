const SENSITIVE_KEY_PATTERN =
  /(secret|password|token|authorization|cookie|apikey|api_key|service_role|anon_key|credential|database_url|redis_url|private_key)/i;

const BEARER_OR_KEY_VALUE_PATTERN =
  /(Bearer\s+[A-Za-z0-9\-._~+/]+=*|AIza[0-9A-Za-z\-_]{20,}|gsk_[0-9A-Za-z]{20,}|sk-or-v1-[0-9a-fA-F]{20,}|postgresql?:\/\/[^:\s]+:[^@\s]+@|rediss?:\/\/:[^@\s]+@)/g;

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[MAX_DEPTH]";
  if (typeof value === "string") {
    return value.replace(BEARER_OR_KEY_VALUE_PATTERN, "[REDACTED]");
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? "[REDACTED]"
        : redactValue(entry, depth + 1);
    }
    return output;
  }
  return value;
}

export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export function createLogger(service = "api"): Logger {
  const write = (level: string, msg: string, meta?: Record<string, unknown>) => {
    const safeMeta = meta ? (redactValue(meta) as Record<string, unknown>) : undefined;
    const line = JSON.stringify({
      level,
      service,
      msg: redactValue(msg),
      ...safeMeta,
      ts: new Date().toISOString()
    });
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };
  return {
    info: (msg, meta) => write("info", msg, meta),
    warn: (msg, meta) => write("warn", msg, meta),
    error: (msg, meta) => write("error", msg, meta)
  };
}
