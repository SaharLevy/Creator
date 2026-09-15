import type { NextFunction, Request, Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import type { Types } from "mongoose";
import { UnauthorizedError } from "./customErrors.js";

/**
 * Sessions are a signed JWT in an httpOnly cookie. Stateless on purpose:
 * no session collection, no Redis lookup per request, and logout is
 * clearing the cookie. The trade is that a token cannot be revoked before
 * it expires, which is fine for a seven-day session on a product with no
 * admin roles yet. `SESSION_SECRET` signs it (HS256).
 *
 * `requireAuth` reads the cookie and attaches `req.userId`. Only the id —
 * handlers that need the document load it through the users manager, so
 * a stale cookie can never carry a stale balance.
 */
export const SESSION_COOKIE = "session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

declare module "express-serve-static-core" {
  interface Request {
    userId?: string;
  }
}

function secret(): Uint8Array {
  const value = process.env.SESSION_SECRET;
  if (!value) throw new Error("SESSION_SECRET is not set");
  return new TextEncoder().encode(value);
}

export function signSession(userId: string | Types.ObjectId): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId.toString())
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secret());
}

export async function verifySession(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_SECONDS * 1000,
    path: "/",
  };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = (req.cookies as Record<string, string | undefined> | undefined)?.[SESSION_COOKIE];
  const userId = token ? await verifySession(token) : null;
  if (userId === null) {
    next(new UnauthorizedError());
    return;
  }
  req.userId = userId;
  next();
}

/** The id `requireAuth` attached. Throwing here means a route forgot the middleware. */
export function userIdOf(req: Request): string {
  if (req.userId === undefined) throw new UnauthorizedError();
  return req.userId;
}
