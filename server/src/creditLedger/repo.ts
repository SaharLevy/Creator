import { ledgerReasonSchema } from "@creator/shared";
import type { ClientSession } from "mongoose";
import { RenderJob } from "../renderJobs/model.js";
import { LedgerEntry } from "./model.js";
import { chargeReasonSchema, type LedgerEntryData, type OrphanCharge } from "./types.js";

/** Insert and read only: the ledger is append-only, so there is no update or delete here. */
export class Repo {
  /** Array form, because that is the only form of `create` that takes a session. */
  static async create(entry: LedgerEntryData, session: ClientSession): Promise<void> {
    await LedgerEntry.create([entry], { session });
  }

  /**
   * Job charges made in the window whose job was never written: the request
   * died between the charge and the job. A charge refunded at once (it lost
   * a claim race) has no job either, so refunded ones are excluded. Uses the
   * `{ reason, createdAt }` index, then the `jobId` indexes for the lookups.
   */
  static listChargesWithoutJob(from: Date, to: Date): Promise<OrphanCharge[]> {
    return LedgerEntry.aggregate<OrphanCharge>([
      {
        $match: {
          reason: { $in: chargeReasonSchema.options },
          createdAt: { $gte: from, $lte: to },
        },
      },
      {
        $lookup: {
          from: RenderJob.collection.collectionName,
          localField: "jobId",
          foreignField: "_id",
          as: "job",
        },
      },
      { $match: { job: { $size: 0 } } },
      {
        $lookup: {
          from: LedgerEntry.collection.collectionName,
          localField: "jobId",
          foreignField: "jobId",
          as: "sameJob",
        },
      },
      { $match: { "sameJob.reason": { $ne: ledgerReasonSchema.enum.refund } } },
      { $project: { userId: 1, jobId: 1, delta: 1 } },
    ]).exec();
  }
}
