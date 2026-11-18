import type { ObjectIdString } from "@creator/shared";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { z } from "zod";

/**
 * Three queues, not one. `renders` submits paid vendor calls, capped at the
 * vendor's concurrency limit. It submits and returns; the result comes back
 * through the webhook or the reconciler.
 * `finalize` is FFmpeg, CPU-bound, and would otherwise hold a vendor slot
 * while encoding.
 * `reexport` is the free redraw of the text over a stored master. It carries
 * the same payload as `finalize` and runs the same collect, on its own queue
 * so a two-second redraw never waits behind paid results being stored.
 * Each has its own `Worker` in worker.ts with its own concurrency.
 *
 * Redis must run with `--maxmemory-policy noeviction` (see compose) or
 * BullMQ loses jobs silently. `maxRetriesPerRequest: null` is BullMQ's own
 * requirement for the blocking connection.
 */
export const queueNameSchema = z.enum(["renders", "finalize", "reexport"]);

/** BullMQ's per-entry name. Workers don't read it; it labels entries in Redis. */
export const queueJobNameSchema = z.enum(["run", "collect"]);

export interface RendersJob {
  jobId: ObjectIdString;
}

export interface FinalizeJob {
  stepId: ObjectIdString;
}

/**
 * No fixed `jobId`: BullMQ silently drops an `add` whose id it still holds,
 * and a job is enqueued many times over its life (once per step, plus
 * reconciler retries). Duplicates are expected instead, and made harmless by
 * the step claims in `renderSteps/repo.ts`. Finished entries are trimmed so
 * Redis doesn't grow without bound.
 */
const JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
};

let connection: Redis | null = null;
let renders: Queue<RendersJob> | null = null;
let finalize: Queue<FinalizeJob> | null = null;
let reExport: Queue<FinalizeJob> | null = null;

export function redisConnection(): Redis {
  if (connection === null) {
    const url = process.env.REDIS_URL;
    if (!url) throw new Error("REDIS_URL is not set");
    connection = new Redis(url, { maxRetriesPerRequest: null });
  }
  return connection;
}

/** Created on first use, so importing this file never opens a Redis connection. */
function newQueue<T>(name: string): Queue<T> {
  return new Queue<T>(name, { connection: redisConnection(), defaultJobOptions: JOB_OPTIONS });
}

/**
 * Tests replace the queues with these so nothing needs Redis. The manager
 * only ever calls `add`, so that is all a fake has to provide.
 */
export interface Enqueuer<T> {
  add(name: string, payload: T): Promise<unknown>;
}

let rendersOverride: Enqueuer<RendersJob> | null = null;
let finalizeOverride: Enqueuer<FinalizeJob> | null = null;
let reExportOverride: Enqueuer<FinalizeJob> | null = null;

export function enqueueRender(payload: RendersJob): Promise<unknown> {
  if (rendersOverride) return rendersOverride.add(queueJobNameSchema.enum.run, payload);
  renders ??= newQueue<RendersJob>(queueNameSchema.enum.renders);
  return renders.add(queueJobNameSchema.enum.run, payload);
}

export function enqueueFinalize(payload: FinalizeJob): Promise<unknown> {
  if (finalizeOverride) return finalizeOverride.add(queueJobNameSchema.enum.collect, payload);
  finalize ??= newQueue<FinalizeJob>(queueNameSchema.enum.finalize);
  return finalize.add(queueJobNameSchema.enum.collect, payload);
}

export function enqueueReExport(payload: FinalizeJob): Promise<unknown> {
  if (reExportOverride) return reExportOverride.add(queueJobNameSchema.enum.collect, payload);
  reExport ??= newQueue<FinalizeJob>(queueNameSchema.enum.reexport);
  return reExport.add(queueJobNameSchema.enum.collect, payload);
}

/** One fake per queue, all required, so a queue added later can't be left talking to Redis. */
export interface QueueFakes {
  renders: Enqueuer<RendersJob>;
  finalize: Enqueuer<FinalizeJob>;
  reExport: Enqueuer<FinalizeJob>;
}

/** Installs the fakes; `null` puts the real queues back. */
export function setQueuesForTest(fakes: QueueFakes | null): void {
  rendersOverride = fakes?.renders ?? null;
  finalizeOverride = fakes?.finalize ?? null;
  reExportOverride = fakes?.reExport ?? null;
}
