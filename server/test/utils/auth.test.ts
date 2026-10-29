import cookieParser from "cookie-parser";
import express from "express";
import { StatusCodes } from "http-status-codes";
import { SignJWT } from "jose";
import { Types } from "mongoose";
import request from "supertest";
import {
  requireAuth,
  SESSION_COOKIE,
  sessionCookieOptions,
  sessionSecret,
  signSession,
  userIdOf,
  verifySession,
} from "../../src/utils/auth.js";
import { errorHandler } from "../../src/utils/errorHandler.js";

const SECRET = "test-secret-at-least-thirty-two-bytes";
const NODE_ENV = process.env.NODE_ENV;
process.env.SESSION_SECRET = SECRET;

afterEach(() => {
  process.env.SESSION_SECRET = SECRET;
  process.env.NODE_ENV = NODE_ENV;
});

const app = express();
app.use(cookieParser());
app.get("/private", requireAuth, (req, res) => {
  res.status(StatusCodes.OK).json({ userId: userIdOf(req).toHexString() });
});
app.get("/forgot-middleware", (req, res) => {
  res.status(StatusCodes.OK).json({ userId: userIdOf(req).toHexString() });
});
app.use(errorHandler);

/** A token signed with the real secret but carrying whatever `sub` the test needs. */
function signRaw(sub: string | undefined, expiresAt: number | string = "1h"): Promise<string> {
  const jwt = new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setIssuedAt();
  if (sub !== undefined) jwt.setSubject(sub);
  return jwt.setExpirationTime(expiresAt).sign(sessionSecret());
}

describe("signSession / verifySession", () => {
  it("round-trips the user id through a signed token as an ObjectId", async () => {
    const userId = new Types.ObjectId();
    const verified = await verifySession(await signSession(userId));
    expect(verified).toBeInstanceOf(Types.ObjectId);
    expect(verified?.equals(userId)).toBe(true);
  });

  it("returns null for a garbage token", async () => {
    expect(await verifySession("not.a.jwt")).toBeNull();
    expect(await verifySession("")).toBeNull();
  });

  it("returns null for a token signed with a different secret", async () => {
    const token = await signSession(new Types.ObjectId());
    process.env.SESSION_SECRET = "someone-else-at-least-thirty-two-bytes";
    expect(await verifySession(token)).toBeNull();
  });

  it("returns null for a validly signed token whose sub is not an ObjectId", async () => {
    expect(await verifySession(await signRaw("not-an-object-id"))).toBeNull();
  });

  it("returns null for a validly signed token with no sub", async () => {
    expect(await verifySession(await signRaw(undefined))).toBeNull();
  });

  it("returns null for an expired token", async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    const token = await signRaw(new Types.ObjectId().toHexString(), past);
    expect(await verifySession(token)).toBeNull();
  });

  it("throws rather than returning null when SESSION_SECRET is missing", async () => {
    const token = await signSession(new Types.ObjectId());
    delete process.env.SESSION_SECRET;
    await expect(verifySession(token)).rejects.toThrow("SESSION_SECRET must be at least");
  });
});

describe("sessionSecret", () => {
  it("refuses a secret under 32 bytes", () => {
    process.env.SESSION_SECRET = "change-me";
    expect(() => sessionSecret()).toThrow("SESSION_SECRET must be at least 32 bytes");
  });
});

describe("sessionCookieOptions", () => {
  it.each([
    ["production", true],
    ["staging", true],
    ["development", false],
    ["test", false],
  ])("marks the cookie Secure everywhere but a local machine (NODE_ENV=%s)", (env, secure) => {
    process.env.NODE_ENV = env;
    expect(sessionCookieOptions().secure).toBe(secure);
  });
});

describe("requireAuth", () => {
  it("answers 401 unauthorized when the cookie is missing", async () => {
    const res = await request(app).get("/private");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Not signed in", code: "unauthorized" });
  });

  it("answers 401 unauthorized when the cookie does not verify", async () => {
    const res = await request(app).get("/private").set("Cookie", `${SESSION_COOKIE}=garbage`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });

  it("answers 401 unauthorized when the cookie's sub is not an ObjectId", async () => {
    const token = await signRaw("not-an-object-id");
    const res = await request(app).get("/private").set("Cookie", `${SESSION_COOKIE}=${token}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });

  it("attaches the user id from a valid cookie", async () => {
    const userId = new Types.ObjectId();
    const token = await signSession(userId);
    const res = await request(app).get("/private").set("Cookie", `${SESSION_COOKIE}=${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: userId.toHexString() });
  });
});

describe("userIdOf", () => {
  it("answers 500 internal when a route forgot the middleware, so the bug is not a logout", async () => {
    const token = await signSession(new Types.ObjectId());
    const res = await request(app)
      .get("/forgot-middleware")
      .set("Cookie", `${SESSION_COOKIE}=${token}`);
    expect(res.status).toBe(500);
    expect(res.body.code).toBe("internal");
  });
});
