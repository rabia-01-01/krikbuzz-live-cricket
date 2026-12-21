import type { NextFunction, Request, Response } from "express";
import type { ApiErrorBody } from "@krikbuzz/contracts";
import type { Logger } from "../config/logger.js";

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function sendError(res: Response, statusCode: number, code: string, message: string): void {
  const body: ApiErrorBody = { error: { code, message } };
  res.status(statusCode).json(body);
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof AppError) {
      sendError(res, err.statusCode, err.code, err.message);
      return;
    }

    // Handle Express JSON syntax errors cleanly
    if (typeof err === "object" && err !== null && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
      sendError(res, 400, "INVALID_JSON", "Request body must be valid JSON.");
      return;
    }

    logger.error("Unhandled request error", {
      method: req.method,
      path: req.path,
      error: err instanceof Error ? err.message : String(err)
    });
    sendError(res, 500, "INTERNAL_ERROR", "An unexpected server error occurred.");
  };
}
