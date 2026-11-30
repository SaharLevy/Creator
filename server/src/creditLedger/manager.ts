import { errorCodeSchema, ledgerReasonSchema } from "@creator/shared";
import { Types } from "mongoose";
import { inTransaction } from "../config/db.js";
import { Repo as RenderJobRepo } from "../renderJobs/repo.js";
import { Repo as UserRepo } from "../users/repo.js";
import { PaymentRequiredError } from "../utils/customErrors.js";
import { isDuplicateKeyError } from "../utils/duplicateKey.js";
import { messageOf } from "../utils/messageOf.js";
import { Repo } from "./repo.js";
import type { Charge, ChargeReason } from "./types.js";

/** Long enough that a charge made a second ago still has its job write in flight. */
const UNSETTLED_AFTER_MS = 5 * 60 * 1000;

/**
 * How far back the settle sweep looks, from the charge for a job never
 * written and from the failure for a job never refunded. A sweep runs
 * every minute, so a day is far more retries than either needs.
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
  static async charge(
    userId: Types.ObjectId,
    credits: number,
    reason: ChargeReason
  ): Promise<Charge> {
    if (!Number.isInteger(credits) || credits < 1) {
      throw new Error(`Refusing to charge ${credits} credits`);
    }
    const jobId = new Types.ObjectId();
    await inTransaction(async (session) => {
      if (!(await UserRepo.deductCredits(userId, credits, session))) {
        throw new PaymentRequiredError(errorCodeSchema.enum.insufficient_credits);
      }
      await Repo.create({ userId, delta: -credits, reason, jobId }, session);
    });
    return { jobId, credits };
  }

  /**
   * Adds credits that no job or payment explains, under `grant`. No job id,
   * so the refund index never sees it. Same guard as `charge`: anything but
   * a whole number of at least one is refused, or a negative grant would
   * spend credits past the balance guard.
   */
  static async grant(userId: Types.ObjectId, credits: number): Promise<void> {
    if (!Number.isInteger(credits) || credits < 1) {
      throw new Error(`Refusing to grant ${credits} credits`);
    }
    await inTransaction(async (session) => {
      await Repo.create({ userId, delta: credits, reason: ledgerReasonSchema.enum.grant }, session);
      await UserRepo.addCredits(userId, credits, session);
    });
  }

  /**
   * Adds a paid pack's credits under `purchase`. Safe to repeat: Stripe
   * delivers the same event more than once, and the unique `stripePaymentId`
   * index rejects a second row, which aborts that call's transaction before
   * its balance write. False when it was already credited. Same amount
   * guard as `grant`.
   */
  static async purchase(
    userId: Types.ObjectId,
    credits: number,
    stripePaymentId: string
  ): Promise<boolean> {
    if (!Number.isInteger(credits) || credits < 1) {
      throw new Error(`Refusing to credit a purchase of ${credits} credits`);
    }
    const entry = {
      userId,
      delta: credits,
      reason: ledgerReasonSchema.enum.purchase,
      stripePaymentId,
    };
    try {
      await inTransaction(async (session) => {
        await Repo.create(entry, session);
        await UserRepo.addCredits(userId, credits, session);
      });
    } catch (err) {
      if (isDuplicateKeyError(err, "stripePaymentId")) return false;
      throw err;
    }
    return true;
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
   * writes), and a failed job whose refund didn't land. The first is
   * found by when it was charged, the second by when it failed, so a job
   * that fails long after its charge is still caught. Anything younger
   * than `UNSETTLED_AFTER_MS` is left alone: its job, or its refund, may
   * still be being written. Safe to repeat, because `refund` is. A refund
   * that throws is logged and left for the next sweep; it doesn't stop the
   * rest.
   */
  static async settle(now = new Date()): Promise<number> {
    const from = new Date(now.getTime() - SETTLE_WINDOW_MS);
    const to = new Date(now.getTime() - UNSETTLED_AFTER_MS);
    const [orphans, failures] = await Promise.all([
      Repo.listChargesWithoutJob(from, to),
      RenderJobRepo.listUnrefundedFailures(from, to),
    ]);
    const owed = [
      ...orphans.map((c) => ({ userId: c.userId, charge: { jobId: c.jobId, credits: -c.delta } })),
      ...failures.map((j) => ({
        userId: j.userId,
        charge: { jobId: j._id, credits: j.creditsHeld },
      })),
    ];
    let settled = 0;
    for (const { userId, charge } of owed) {
      try {
        if (await Manager.refund(userId, charge)) settled += 1;
      } catch (err) {
        console.error(`[settle] job ${charge.jobId}: ${messageOf(err)}`);
      }
    }
    return settled;
  }
}
