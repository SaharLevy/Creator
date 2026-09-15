import request from "supertest";
import { createApp } from "../../src/app.js";
import { useMongo } from "../setup/mongo.js";

process.env.SESSION_SECRET = "test-secret";

useMongo();

const app = createApp();
const EMAIL = "noam@example.com";
const PASSWORD = "correct horse battery";

function sessionCookie(res: request.Response): string {
  const header = res.get("Set-Cookie")?.find((c) => c.startsWith("session="));
  if (header === undefined) throw new Error("no session cookie in response");
  return header;
}

describe("POST /api/auth/register", () => {
  it("creates the account, sets a session cookie and returns the user without the hash", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: EMAIL, creditBalance: 0, emailVerifiedAt: null });
    expect(res.body._id).toMatch(/^[0-9a-f]{24}$/);
    expect(res.body).not.toHaveProperty("passwordHash");
    const cookie = sessionCookie(res);
    expect(cookie).toMatch(/^session=[^;]+;/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it("answers 400 validation_failed with a details line for a short password", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: EMAIL, password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.details).toEqual([expect.stringMatching(/^password: /)]);
  });

  it("answers 409 email_taken for a duplicate", async () => {
    await request(app).post("/api/auth/register").send({ email: EMAIL, password: PASSWORD });
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("email_taken");
  });
});

describe("POST /api/auth/login", () => {
  it("answers 200 with the user and a fresh session cookie", async () => {
    await request(app).post("/api/auth/register").send({ email: EMAIL, password: PASSWORD });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(EMAIL);
    expect(res.body).not.toHaveProperty("passwordHash");
    expect(sessionCookie(res)).toMatch(/^session=[^;]+;/);
  });

  it("answers 401 bad_credentials for a wrong password and sets no cookie", async () => {
    await request(app).post("/api/auth/register").send({ email: EMAIL, password: PASSWORD });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: EMAIL, password: "not the password" });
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
    const registered = await request(app)
      .post("/api/auth/register")
      .send({ email: EMAIL, password: PASSWORD });
    const res = await request(app).get("/api/auth/me").set("Cookie", sessionCookie(registered));
    expect(res.status).toBe(200);
    expect(res.body._id).toBe(registered.body._id);
    expect(res.body.email).toBe(EMAIL);
  });
});

describe("POST /api/auth/logout", () => {
  it("answers 204 and clears the session cookie", async () => {
    const registered = await request(app)
      .post("/api/auth/register")
      .send({ email: EMAIL, password: PASSWORD });
    const res = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", sessionCookie(registered));
    expect(res.status).toBe(204);
    const cleared = sessionCookie(res);
    expect(cleared).toMatch(/^session=;/);
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});
