import { ledgerReasonSchema } from "@creator/shared";
import type { ClientSession } from "mongoose";
import { RenderJob } from "../renderJobs/model.js";
import { terminalFailureSchema } from "../renderJobs/types.js";
import { LedgerEntry } from "./model.js";
import type { LedgerEntryData, UnsettledCharge } from "./types.js";

/** Insert and read only: the ledger is append-only, so there is no update or delete here. */
export class Repo {
  /** Array form, because that is the only form of `create` that takes a session. */
  static async create(entry: LedgerEntryData, session: ClientSession): Promise<void> {
    await LedgerEntry.create([entry], { session });
  }

  /**
   * Job charges made in the window that are owed back: no refund row for the
   * job yet, and either no job at all (the request died before writing it)
   * or a job that failed. Filtered in Mongo, so the sweep reads only what it
   * will refund. The first lookup uses the `jobId` index.
   */
  static listUnsettledCharges(from: Date, to: Date): Promise<UnsettledCharge[]> {
    return LedgerEntry.aggregate<UnsettledCharge>([
      { $match: { reason: ledgerReasonSchema.enum.render, createdAt: { $gte: from, $lte: to } } },
      {
        $lookup: {
          from: LedgerEntry.collection.collectionName,
          localField: "jobId",
          foreignField: "jobId",
          as: "sameJob",
        },
      },
      { $match: { "sameJob.reason": { $ne: ledgerReasonSchema.enum.refund } } },
      {
        $lookup: {
          from: RenderJob.collection.collectionName,
          localField: "jobId",
          foreignField: "_id",
          as: "job",
        },
      },
      {
        $match: {
          $or: [{ job: { $size: 0 } }, { "job.status": { $in: terminalFailureSchema.options } }],
        },
      },
      { $sort: { createdAt: 1 } },
      { $project: { userId: 1, jobId: 1, delta: 1 } },
    ]).exec();
  }
}
