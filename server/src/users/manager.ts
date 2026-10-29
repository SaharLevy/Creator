import { randomBytes, type ScryptOptions, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { errorCodeSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { ConflictError, UnauthorizedError } from "../utils/customErrors.js";
import { isDuplicateKeyError } from "../utils/duplicateKey.js";
import { toIdString } from "../utils/ids.js";
import { Repo } from "./repo.js";
import type { UserDoc, UserResponse } from "./types.js";

const KEY_LENGTH = 64;
const SCRYPT_COST = { N: 2 ** 17, r: 8, p: 1 };

/**
 * Passwords are hashed with Node's own scrypt (no dependency) at OWASP's
 * cost, N=2^17, about 128 MB per hash. The stored form is
 * `scrypt$N$r$p$salt$hash` (hex), so the cost and salt travel with the hash
 * and raising the cost later doesn't break existing passwords. Login
 * fails with the same code for an unknown email and a wrong password. That
 * hides nothing on its own: register answers `email_taken`, and an unknown
 * email skips scrypt and answers faster. Rate limiting is the real guard.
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
      if (isDuplicateKeyError(err, "email")) {
        throw new ConflictError(errorCodeSchema.enum.email_taken);
      }
      throw err;
    }
  }

  static async login(email: string, password: string): Promise<UserDoc> {
    const user = await Repo.findByEmail(email);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedError(errorCodeSchema.enum.bad_credentials);
    }
    return user;
  }

  static findById(id: Types.ObjectId): Promise<UserDoc> {
    return Repo.findById(id);
  }

  static toResponse(user: UserDoc): UserResponse {
    return {
      _id: toIdString(user._id),
      email: user.email,
      creditBalance: user.creditBalance,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
    };
  }
}

/** `promisify` only types scrypt's overload without options, so it is wrapped by hand. */
function scrypt(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keyLength, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/**
 * scrypt needs about 128·N·r bytes and refuses anything over `maxmem`, so the
 * cap is derived from the cost, doubled for headroom. A fixed cap would make
 * a hash stored at a higher cost fail to verify.
 */
function scryptOptions(N: number, r: number, p: number): ScryptOptions {
  return { N, r, p, maxmem: 256 * N * r };
}

async function hashPassword(password: string): Promise<string> {
  const { N, r, p } = SCRYPT_COST;
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LENGTH, scryptOptions(N, r, p));
  return ["scrypt", N, r, p, salt.toString("hex"), hash.toString("hex")].join("$");
}

/** Hashes with the cost stored alongside the hash, not today's `SCRYPT_COST`. */
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, N, r, p, saltHex, hashHex] = stored.split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const cost = scryptOptions(Number(N), Number(r), Number(p));
  const hash = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length, cost);
  return timingSafeEqual(hash, expected);
}
