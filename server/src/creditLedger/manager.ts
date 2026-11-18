import { errorCodeSchema, ledgerReasonSchema } from "@creator/shared";
import { Types } from "mongoose";
import { inTransaction } from "../config/db.js";
import { Repo as UserRepo } from "../users/repo.js";
import { PaymentRequiredError } from "../utils/customErrors.js";
import { isDuplicateKeyError } from "../utils/duplicateKey.js";
import { messageOf } from "../utils/messageOf.js";
import { Repo } from "./repo.js";
import type { Charge } from "./types.js";

/** Long enough that a charge made a second ago still has its job write in flight. */
const UNSETTLED_AFTER_MS = 5 * 60 * 1000;

/**
 * How far back the settle sweep looks. A job can fail hours after its
 * charge (an unreadable vendor status is given six), so a day covers it.
 */
const SETTLE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Every credit move is two writes, the ledger row and the user's cached
 * balance, made in one transaction: both land or neither does, so the
 * balance always equals the ledger sum.
 *
 * A job that doesn't complete is refunded in full, whatever the failure
 * code (decided 2026-11-18): the user got no video either way.
 */
export class Manager {
  /**
   * Pays for a job before it exists. The job's id is chosen here, so the
   * charge row names it and the job is created with it. The guarded
   * balance write is the check: two charges racing for the last credits
   * conflict, and the retried one finds too few. A price that isn't a
   * whole number of at least one is refused outright: a negative one would
   * pass the balance guard and add credits.
   */
  static async charge(userId: Types.ObjectId, credits: number): Promise<Charge> {
    if (!Number.isInteger(credits) || credits < 1) {
      throw new Error(`Refusing to charge ${credits} credits`);
    }
    const jobId = new Types.ObjectId();
    await inTransaction(async (session) => {
      if (!(await UserRepo.deductCredits(userId, credits, session))) {
        throw new PaymentRequiredError(errorCodeSchema.enum.insufficient_credits);
      }
      const entry = { userId, delta: -credits, reason: ledgerReasonSchema.enum.render, jobId };
      await Repo.create(entry, session);
    });
    return { jobId, credits };
  }

  /**
   * Gives a charge back in full. Safe to repeat: the unique `{ jobId, reason }`
   * index rejects a second refund row for the same job, which aborts that
   * call's transaction before its balance write. False when it was already
   * refunded.
   */
  static async refund(userId: Types.ObjectId, charge: Charge): Promise<boolean> {
    const entry = {
      userId,
      delta: charge.credits,
      reason: ledgerReasonSchema.enum.refund,
      jobId: charge.jobId,
    };
    try {
      await inTransaction(async (session) => {
        await Repo.create(entry, session);
        await UserRepo.addCredits(userId, charge.credits, session);
      });
    } catch (err) {
      if (isDuplicateKeyError(err, "jobId")) return false;
      throw err;
    }
    return true;
  }

  /**
   * Reconciler sweep. Refunds what a crash kept from being refunded: a
   * charge whose job was never created (the request died between the two
   * writes), and a failed job whose refund didn't land. A charge younger
   * than `UNSETTLED_AFTER_MS` is left alone, since its job may still be
   * being written. Safe to repeat, because `refund` is. A refund that
   * throws is logged and left for the next sweep; it doesn't stop the rest.
   */
  static async settle(now = new Date()): Promise<number> {
    const owed = await Repo.listUnsettledCharges(
      new Date(now.getTime() - SETTLE_WINDOW_MS),
      new Date(now.getTime() - UNSETTLED_AFTER_MS)
    );
    let settled = 0;
    for (const charge of owed) {
      try {
        const credits = -charge.delta;
        if (await Manager.refund(charge.userId, { jobId: charge.jobId, credits })) settled += 1;
      } catch (err) {
        console.error(`[settle] charge ${charge._id}: ${messageOf(err)}`);
      }
    }
    return settled;
  }
}
