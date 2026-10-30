import { errorCodeSchema } from "@creator/shared";
import type { NextFunction, Request, Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import type { Types } from "mongoose";
import { UnauthorizedError } from "./customErrors.js";
import { objectId } from "./validators.js";

/**
 * Sessions are a signed JWT in an httpOnly cookie. Stateless on purpose:
 * no session collection, no Redis lookup per request, and logout is
 * clearing the cookie. The trade is that a token cannot be revoked before
 * it expires, which is fine for a seven-day session on a product with no
 * admin roles yet. `SESSION_SECRET` signs it (HS256).
 *
 * `requireAuth` reads the cookie and attaches `req.userId`. Only the id:
 * handlers that need the document load it through the users manager, so
 * a stale cookie can never carry a stale balance.
 */
export const SESSION_COOKIE = "session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const MIN_SECRET_BYTES = 32;

declare module "express-serve-static-core" {
  interface Request {
    userId?: Types.ObjectId;
  }
}

/**
 * The HS256 key. A short one can be brute-forced offline from any cookie,
 * which is session forgery, so under 32 bytes is refused. `index.ts` calls
 * this at boot, so a bad secret stops the server instead of the first login.
 */
export function sessionSecret(): Uint8Array {
  const key = new TextEncoder().encode(process.env.SESSION_SECRET ?? "");
  if (key.length < MIN_SECRET_BYTES) {
    throw new Error(`SESSION_SECRET must be at least ${MIN_SECRET_BYTES} bytes`);
  }
  return key;
}

export function signSession(userId: Types.ObjectId): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId.toHexString())
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(sessionSecret());
}

/**
 * The user id a token was signed for, or `null` for a token that is forged,
 * expired or malformed. A bad cookie is a normal outcome, not an error. A
 * bad `SESSION_SECRET` is read outside the `try`, so it still throws.
 */
export async function verifySession(token: string): Promise<Types.ObjectId | null> {
  const key = sessionSecret();
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    const parsed = objectId.safeParse(payload.sub);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: !["development", "test"].includes(process.env.NODE_ENV ?? ""),
    maxAge: SESSION_TTL_SECONDS * 1000,
    path: "/",
  };
}

/** Signs a session for `userId` and sets it as the cookie. Register and login both end here. */
export async function startSession(res: Response, userId: Types.ObjectId): Promise<void> {
  res.cookie(SESSION_COOKIE, await signSession(userId), sessionCookieOptions());
}

/** Logout. Cleared with the options it was set with, so the attributes cannot drift. */
export function endSession(res: Response): void {
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  const userId = typeof token === "string" ? await verifySession(token) : null;
  if (!userId) throw new UnauthorizedError(errorCodeSchema.enum.unauthorized);
  req.userId = userId;
  next();
}

/**
 * The id `requireAuth` attached. A missing one means a route forgot the
 * middleware: a plain `Error`, so it surfaces as a 500 and gets fixed,
 * instead of a 401 that looks like a logged-out user.
 */
export function userIdOf(req: Pick<Request, "userId">): Types.ObjectId {
  if (!req.userId) throw new Error("requireAuth is not mounted on this route");
  return req.userId;
}
