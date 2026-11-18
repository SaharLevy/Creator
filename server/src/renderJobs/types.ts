import { type renderJobKindSchema, renderJobStatusSchema } from "@creator/shared";
import type { HydratedDocument, InferRawDocTypeFromSchema, InferSchemaType, Types } from "mongoose";
import { z } from "zod";
import type { renderJobSchema, sheetJobSchema, videoJobSchema } from "./model.js";

export type {
  FailureCode,
  RenderJobKind,
  RenderJobStatus,
  RenderJobStatusResponse,
} from "@creator/shared";

type JobBase = Omit<InferSchemaType<typeof renderJobSchema>, "kind">;

/** A literal `kind` on each, so `job.kind === renderJobKindSchema.enum.sheet` narrows the union. */
export type SheetJobData = JobBase &
  InferSchemaType<typeof sheetJobSchema> & { kind: typeof renderJobKindSchema.enum.sheet };
export type VideoJobData = JobBase &
  InferSchemaType<typeof videoJobSchema> & { kind: typeof renderJobKindSchema.enum.render };

export type SheetJobDoc = HydratedDocument<SheetJobData>;
export type VideoJobDoc = HydratedDocument<VideoJobData>;
export type RenderJobDoc = SheetJobDoc | VideoJobDoc;

type NewJobBase = Pick<InferRawDocTypeFromSchema<typeof renderJobSchema>, "userId" | "provider"> &
  Partial<Pick<InferRawDocTypeFromSchema<typeof renderJobSchema>, "_id" | "creditsHeld">>;

/**
 * What a caller supplies; `kind` comes from the model, the rest from schema
 * defaults. A paid job brings `_id` and `creditsHeld` from its charge.
 */
export type NewSheetJob = NewJobBase &
  Omit<InferRawDocTypeFromSchema<typeof sheetJobSchema>, "_id">;
export type NewVideoJob = NewJobBase &
  Omit<InferRawDocTypeFromSchema<typeof videoJobSchema>, "_id">;

export interface JobTotals {
  billableUnits: number | null;
  estimatedCostUsd: number | null;
}

/**
 * What the webhook did with a delivery. Every one is answered 200: `unknown`
 * names a request we never made, `ignored` a step that already moved on.
 */
export const webhookOutcomeSchema = z.enum(["enqueued", "ignored", "unknown"]);
export type WebhookOutcome = z.infer<typeof webhookOutcomeSchema>;

/**
 * What the reconciler does with a submitted step past the vendor timeout:
 * `poll` hands it to collect, `wait` leaves it for the next sweep,
 * `timedOut` means it was failed.
 */
export const expiryOutcomeSchema = z.enum(["poll", "wait", "timedOut"]);
export type ExpiryOutcome = z.infer<typeof expiryOutcomeSchema>;

/** The statuses a job can still move from. The one definition of "active". */
export const activeStatusSchema = renderJobStatusSchema.extract(["queued", "processing"]);

/** The statuses a failed job can end in. `extract` refuses a name that isn't a status. */
export const terminalFailureSchema = renderJobStatusSchema.extract(["failed", "nsfw", "canceled"]);
export type TerminalFailure = z.infer<typeof terminalFailureSchema>;

/** A failed paid job the settle sweep will refund. */
export interface UnrefundedJob {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  creditsHeld: number;
}

/** One reconciler sweep's counts, for the worker's log line. */
export interface ReconcileResult {
  polled: number;
  timedOut: number;
  requeued: number;
  stalled: number;
  released: number;
}
