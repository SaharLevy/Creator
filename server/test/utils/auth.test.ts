import cookieParser from "cookie-parser";
import express from "express";
import { StatusCodes } from "http-status-codes";
import { Types } from "mongoose";
import request from "supertest";
import {
  requireAuth,
  SESSION_COOKIE,
  signSession,
  userIdOf,
  verifySession,
} from "../../src/utils/auth.js";
import { errorHandler } from "../../src/utils/errorHandler.js";

process.env.SESSION_SECRET = "test-secret";

const app = express();
app.use(cookieParser());
app.get("/private", requireAuth, (req, res) => {
  res.status(StatusCodes.OK).json({ userId: userIdOf(req) });
});
app.get("/forgot-middleware", (req, res) => {
  res.status(StatusCodes.OK).json({ userId: userIdOf(req) });
});
app.use(errorHandler);

describe("signSession / verifySession", () => {
  it("round-trips the user id through a signed token", async () => {
    const userId = new Types.ObjectId();
    const token = await signSession(userId);
    expect(await verifySession(token)).toBe(userId.toString());
  });

  it("accepts a string id as well as an ObjectId", async () => {
    const token = await signSession("000000000000000000000001");
    expect(await verifySession(token)).toBe("000000000000000000000001");
  });

  it("returns null for a garbage token", async () => {
    expect(await verifySession("not.a.jwt")).toBeNull();
    expect(await verifySession("")).toBeNull();
  });

  it("returns null for a token signed with a different secret", async () => {
    const token = await signSession(new Types.ObjectId());
    process.env.SESSION_SECRET = "someone-else";
    try {
      expect(await verifySession(token)).toBeNull();
    } finally {
      process.env.SESSION_SECRET = "test-secret";
    }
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

  it("attaches the user id from a valid cookie", async () => {
    const userId = new Types.ObjectId();
    const token = await signSession(userId);
    const res = await request(app).get("/private").set("Cookie", `${SESSION_COOKIE}=${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: userId.toString() });
  });
});

describe("userIdOf", () => {
  it("throws unauthorized when a route forgot the middleware", async () => {
    const token = await signSession(new Types.ObjectId());
    const res = await request(app)
      .get("/forgot-middleware")
      .set("Cookie", `${SESSION_COOKIE}=${token}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });
});
