import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { ConflictError, UnauthorizedError } from "../utils/customErrors.js";
import { Repo } from "./repo.js";
import type { UserDoc, UserResponse } from "./types.js";

const scrypt = promisify(scryptCb);
const KEY_LENGTH = 64;

/**
 * Passwords are hashed with Node's own scrypt — no dependency, and the
 * stored form is `salt:hash` in hex so the salt travels with it. Login
 * fails the same way for an unknown email and a wrong password, so the
 * response never says which emails have accounts.
 *
 * Register relies on the unique index, not a lookup first: two requests
 * for the same email at once both pass a lookup, and only the index can
 * tell them apart.
 */
export class Manager {
  static async register(email: string, password: string): Promise<UserDoc> {
    const passwordHash = await hashPassword(password);
    try {
      return await Repo.create({ email, passwordHash });
    } catch (err) {
      if (isDuplicateKey(err)) throw new ConflictError("Email already registered", "email_taken");
      throw err;
    }
  }

  static async login(email: string, password: string): Promise<UserDoc> {
    const user = await Repo.findByEmail(email);
    if (user === null || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedError("Wrong email or password", "bad_credentials");
    }
    return user;
  }

  static async getById(id: string): Promise<UserDoc> {
    const user = await Repo.findById(id);
    if (user === null) throw new UnauthorizedError();
    return user;
  }

  static toResponse(user: UserDoc): UserResponse {
    return {
      _id: user._id.toString(),
      email: user.email,
      creditBalance: user.creditBalance,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
    };
  }
}

function isDuplicateKey(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const hash = (await scrypt(password, Buffer.from(saltHex, "hex"), KEY_LENGTH)) as Buffer;
  const expected = Buffer.from(hashHex, "hex");
  return hash.length === expected.length && timingSafeEqual(hash, expected);
}
