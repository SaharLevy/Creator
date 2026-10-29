import { randomBytes, scryptSync } from "node:crypto";
import { Types } from "mongoose";
import { Manager } from "../../src/users/manager.js";
import { User } from "../../src/users/model.js";
import { useMongo } from "../setup/mongo.js";

useMongo();

const EMAIL = "noam@example.com";
const PASSWORD = "correct horse battery";

describe("register", () => {
  it("stores a salted scrypt hash, never the password", async () => {
    const user = await Manager.register(EMAIL, PASSWORD);
    expect(user.passwordHash).toMatch(/^scrypt\$131072\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    const stored = await User.findById(user._id).exec();
    expect(stored?.passwordHash).toBe(user.passwordHash);
    expect(stored?.creditBalance).toBe(0);
  });

  it("salts each hash, so the same password hashes differently for two accounts", async () => {
    const a = await Manager.register("a@example.com", PASSWORD);
    const b = await Manager.register("b@example.com", PASSWORD);
    expect(a.passwordHash).not.toBe(b.passwordHash);
  });

  it("rejects a second account on the same email with email_taken", async () => {
    await Manager.register(EMAIL, PASSWORD);
    await expect(Manager.register(EMAIL, "another password 123")).rejects.toMatchObject({
      code: "email_taken",
      statusCode: 409,
    });
    expect(await User.countDocuments()).toBe(1);
  });

  it("treats the email as case-insensitive when checking for duplicates", async () => {
    await Manager.register("Noam@Example.com", PASSWORD);
    await expect(Manager.register("noam@example.com", PASSWORD)).rejects.toMatchObject({
      code: "email_taken",
    });
  });
});

describe("login", () => {
  it("returns the user when the password matches", async () => {
    const registered = await Manager.register(EMAIL, PASSWORD);
    const user = await Manager.login(EMAIL, PASSWORD);
    expect(user._id.equals(registered._id)).toBe(true);
    expect(user.email).toBe(EMAIL);
  });

  it("finds an account registered lowercase when the login email is mixed-case", async () => {
    const registered = await Manager.register(EMAIL, PASSWORD);
    const user = await Manager.login("Noam@Example.com", PASSWORD);
    expect(user._id.equals(registered._id)).toBe(true);
  });

  it("rejects a wrong password with bad_credentials", async () => {
    await Manager.register(EMAIL, PASSWORD);
    await expect(Manager.login(EMAIL, "wrong password here")).rejects.toMatchObject({
      code: "bad_credentials",
      statusCode: 401,
    });
  });

  it("verifies a hash stored at a different cost than today's", async () => {
    const salt = randomBytes(16);
    const hash = scryptSync(PASSWORD, salt, 64, { N: 2 ** 14, r: 8, p: 1 });
    const passwordHash = `scrypt$16384$8$1$${salt.toString("hex")}$${hash.toString("hex")}`;
    await User.create({ email: EMAIL, passwordHash });
    const user = await Manager.login(EMAIL, PASSWORD);
    expect(user.email).toBe(EMAIL);
  });

  it("rejects with bad_credentials when the stored hash is malformed", async () => {
    await User.create({ email: EMAIL, passwordHash: "not-a-hash" });
    await expect(Manager.login(EMAIL, PASSWORD)).rejects.toMatchObject({
      code: "bad_credentials",
    });
  });

  it("rejects an unknown email with the same bad_credentials code", async () => {
    await expect(Manager.login("nobody@example.com", PASSWORD)).rejects.toMatchObject({
      code: "bad_credentials",
      statusCode: 401,
    });
  });
});

describe("findById", () => {
  it("returns the user for a known id", async () => {
    const created = await User.create({ email: EMAIL, passwordHash: "unused" });
    const user = await Manager.findById(created._id);
    expect(user.email).toBe(EMAIL);
  });

  it("rejects an id with no account as 401 unauthorized, not a 404", async () => {
    await expect(Manager.findById(new Types.ObjectId())).rejects.toMatchObject({
      code: "unauthorized",
      statusCode: 401,
    });
  });
});

describe("toResponse", () => {
  it("never includes the password hash", async () => {
    const user = await User.create({ email: EMAIL, passwordHash: "unused" });
    const body = Manager.toResponse(user);
    expect(body).toEqual({
      _id: user._id.toHexString(),
      email: EMAIL,
      creditBalance: 0,
      emailVerifiedAt: null,
      createdAt: user.createdAt.toISOString(),
    });
    expect(Object.keys(body)).not.toContain("passwordHash");
  });
});
