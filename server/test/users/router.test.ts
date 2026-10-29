import { userSchema } from "@creator/shared";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { User } from "../../src/users/model.js";
import { authLimitStore } from "../../src/users/router.js";
import { SESSION_COOKIE, signSession } from "../../src/utils/auth.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";

useMongo();

beforeEach(() => authLimitStore.resetAll());

const app = createApp();
const EMAIL = "noam@example.com";
const PASSWORD = "correct horse battery";

function sessionCookie(res: request.Response): string {
  const header = res.get("Set-Cookie")?.find((c) => c.startsWith("session="));
  if (header === undefined) throw new Error("no session cookie in response");
  return header;
}

function register(email = EMAIL, password = PASSWORD) {
  return request(app).post("/api/auth/register").send({ email, password });
}

function login(email = EMAIL, password = PASSWORD) {
  return request(app).post("/api/auth/login").send({ email, password });
}

/** A user and a cookie for them, without paying for a real password hash. */
async function signedIn() {
  const user = await User.create({ email: EMAIL, passwordHash: "unused" });
  return { user, cookie: `${SESSION_COOKIE}=${await signSession(user._id)}` };
}

describe("POST /api/auth/register", () => {
  it("creates the account, sets a session cookie and returns the user without the hash", async () => {
    const res = await register();
    expect(res.status).toBe(201);
    expect(userSchema.parse(res.body)).toMatchObject({
      email: EMAIL,
      creditBalance: 0,
      emailVerifiedAt: null,
    });
    expect(res.body).not.toHaveProperty("passwordHash");
    const cookie = sessionCookie(res);
    expect(cookie).toMatch(/^session=[^;]+;/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it("answers 400 validation_failed with a details line for a short password", async () => {
    const res = await register(EMAIL, "short");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^password: /)]);
  });

  it("answers 409 email_taken for a duplicate", async () => {
    await register();
    const res = await register();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("email_taken");
    expect(res.get("Set-Cookie")).toBeUndefined();
  });
});

describe("POST /api/auth/login", () => {
  it("answers 200 with the user and a fresh session cookie", async () => {
    await register();
    const res = await login();
    expect(res.status).toBe(200);
    expect(userSchema.parse(res.body).email).toBe(EMAIL);
    expect(res.body).not.toHaveProperty("passwordHash");
    expect(sessionCookie(res)).toMatch(/^session=[^;]+;/);
  });

  it("signs in with a mixed-case email for an account registered lowercase", async () => {
    const registered = await register();
    const res = await login("Noam@Example.com");
    expect(res.status).toBe(200);
    expect(res.body._id).toBe(registered.body._id);
  });

  it("answers 400 validation_failed with a details line for a malformed email", async () => {
    const res = await login("not-an-email");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^email: /)]);
  });

  it("answers 401 bad_credentials for a wrong password and sets no cookie", async () => {
    await register();
    const res = await login(EMAIL, "not the password");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("bad_credentials");
    expect(res.get("Set-Cookie")).toBeUndefined();
  });
});

describe("GET /api/auth/me", () => {
  it("answers 401 unauthorized without a cookie", async () => {
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });

  it("answers 200 with the signed-in user when the cookie is sent", async () => {
    const { user, cookie } = await signedIn();
    const res = await request(app).get("/api/auth/me").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(userSchema.parse(res.body)._id).toBe(user._id.toHexString());
  });

  it("answers 401 unauthorized for a valid cookie whose user was deleted", async () => {
    const { user, cookie } = await signedIn();
    await User.deleteOne({ _id: user._id }).exec();
    const res = await request(app).get("/api/auth/me").set("Cookie", cookie);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });
});

describe("POST /api/auth/logout", () => {
  it("answers 204 and clears the session cookie", async () => {
    const { cookie } = await signedIn();
    const res = await request(app).post("/api/auth/logout").set("Cookie", cookie);
    expect(res.status).toBe(204);
    const cleared = sessionCookie(res);
    expect(cleared).toMatch(/^session=;/);
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe("auth rate limit", () => {
  it("answers 429 rate_limited once register and login share 10 attempts from one IP", async () => {
    for (let i = 0; i < 5; i++) {
      await register("not-an-email");
      await login("not-an-email");
    }
    const res = await login();
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("rate_limited");
  });
});
