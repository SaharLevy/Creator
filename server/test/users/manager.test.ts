import { Manager } from "../../src/users/manager.js";
import { User } from "../../src/users/model.js";
import { useMongo } from "../setup/mongo.js";

useMongo();

const EMAIL = "noam@example.com";
const PASSWORD = "correct horse battery";

describe("register", () => {
  it("stores a salted scrypt hash, never the password", async () => {
    const user = await Manager.register(EMAIL, PASSWORD);
    expect(user.passwordHash).not.toBe(PASSWORD);
    expect(user.passwordHash).toContain(":");
    expect(user.passwordHash).not.toContain(PASSWORD);
    const stored = await User.findById(user._id).exec();
    expect(stored?.passwordHash).toBe(user.passwordHash);
    expect(stored?.creditBalance).toBe(0);
  });

  it("rejects a second account on the same email with email_taken", async () => {
    await Manager.register(EMAIL, PASSWORD);
    await expect(Manager.register(EMAIL, "another password 123")).rejects.toMatchObject({
      code: "email_taken",
      statusCode: 409,
    });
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

  it("rejects a wrong password with bad_credentials", async () => {
    await Manager.register(EMAIL, PASSWORD);
    await expect(Manager.login(EMAIL, "wrong password here")).rejects.toMatchObject({
      code: "bad_credentials",
      statusCode: 401,
    });
  });

  it("rejects an unknown email with the same bad_credentials code", async () => {
    await expect(Manager.login("nobody@example.com", PASSWORD)).rejects.toMatchObject({
      code: "bad_credentials",
    });
  });
});

describe("toResponse", () => {
  it("never includes the password hash", async () => {
    const user = await Manager.register(EMAIL, PASSWORD);
    const body = Manager.toResponse(user);
    expect(body).toEqual({
      _id: user._id.toString(),
      email: EMAIL,
      creditBalance: 0,
      emailVerifiedAt: null,
      createdAt: user.createdAt.toISOString(),
    });
    expect(Object.keys(body)).not.toContain("passwordHash");
  });
});
