import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { UserRole } from "@krikbuzz/contracts";
import { sendError } from "./errors.js";

export interface AuthPrincipal {
  userId: string;
  role: UserRole;
  email?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthPrincipal;
      requestId?: string;
    }
  }
}

export function signAuthToken(
  principal: { id: string; role: UserRole; email: string },
  secret: string,
  expiresIn: string
): string {
  return jwt.sign(
    { role: principal.role, email: principal.email },
    secret,
    {
      subject: principal.id,
      expiresIn: expiresIn as jwt.SignOptions["expiresIn"]
    }
  );
}

function parseBearer(header: string | undefined): string | null {
  if (!header) return null;
  const parts = header.split(" ");
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer") return null;
  return parts[1] || null;
}

export function verifyToken(
  token: string,
  secret: string,
  previousSecret?: string
): AuthPrincipal | null {
  const candidates = previousSecret ? [secret, previousSecret] : [secret];
  for (const key of candidates) {
    try {
      const decoded = jwt.verify(token, key) as jwt.JwtPayload;
      const sub = decoded.sub;
      const role = decoded.role;
      if (typeof sub !== "string" || (role !== "fan" && role !== "admin")) {
        return null;
      }
      return {
        userId: sub,
        role,
        email: typeof decoded.email === "string" ? decoded.email : undefined
      };
    } catch {
      // try previous secret for zero-downtime JWT key rotation
    }
  }
  return null;
}

export function createOptionalAuth(secret: string, previousSecret?: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const token = parseBearer(req.headers.authorization);
    if (token) {
      const principal = verifyToken(token, secret, previousSecret);
      if (principal) req.auth = principal;
    }
    next();
  };
}

export function createRequireAuth(secret: string, previousSecret?: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = parseBearer(req.headers.authorization);
    if (!token) {
      sendError(res, 401, "UNAUTHENTICATED", "Authentication token is required.");
      return;
    }
    const principal = verifyToken(token, secret, previousSecret);
    if (!principal) {
      sendError(res, 401, "INVALID_TOKEN", "Authentication token is invalid or expired.");
      return;
    }
    req.auth = principal;
    next();
  };
}

export function requireRole(role: UserRole) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      sendError(res, 401, "UNAUTHENTICATED", "Authentication token is required.");
      return;
    }
    if (req.auth.role !== role) {
      sendError(res, 403, "FORBIDDEN", "You do not have permission to perform this action.");
      return;
    }
    next();
  };
}
