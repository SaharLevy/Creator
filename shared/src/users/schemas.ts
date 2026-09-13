import { z } from "zod";
import { isoDateString, nullableIsoDateString, objectIdString } from "../common/schemas.js";

/**
 * The account. No `passwordHash` field exists here on purpose — the client
 * imports this package, so anything named in it is a thing someone can read.
 *
 * `creditBalance` is a cache of the creditLedger sum. If the two disagree,
 * the ledger is right.
 */
export const userSchema = z.object({
  _id: objectIdString,
  email: z.email(),
  creditBalance: z.number().int().nonnegative(),
  emailVerifiedAt: nullableIsoDateString,
  createdAt: isoDateString,
});
export type User = z.infer<typeof userSchema>;

export const registerBodySchema = z.object({
  email: z.email(),
  password: z.string().min(12),
});
export type RegisterBody = z.infer<typeof registerBodySchema>;

export const loginBodySchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});
export type LoginBody = z.infer<typeof loginBodySchema>;
