import { Queue } from "bullmq";
import { Redis } from "ioredis";

/**
 * Two queues, not one. `renders` submits paid vendor calls, capped at the
 * vendor's concurrency limit. It submits and returns; the result comes back
 * through the webhook or the reconciler.
 * `finalize` is FFmpeg, CPU-bound, and would otherwise hold a vendor slot
 * while encoding. Each has its own `Worker` in worker.ts with its own
 * concurrency.
 *
 * Redis must run with `--maxmemory-policy noeviction` (see compose) or
 * BullMQ loses jobs silently. `maxRetriesPerRequest: null` is BullMQ's own
 * requirement for the blocking connection.
 */
export const QUEUE_RENDERS = "renders";
export const QUEUE_FINALIZE = "finalize";

export interface RendersJob {
  jobId: string;
}

export interface FinalizeJob {
  stepId: string;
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

export function redisConnection(): Redis {
  if (connection === null) {
    const url = process.env.REDIS_URL;
    if (!url) throw new Error("REDIS_URL is not set");
    connection = new Redis(url, { maxRetriesPerRequest: null });
  }
  return connection;
}

export function rendersQueue(): Queue<RendersJob> {
  if (renders === null) {
    renders = new Queue<RendersJob>(QUEUE_RENDERS, {
      connection: redisConnection(),
      defaultJobOptions: JOB_OPTIONS,
    });
  }
  return renders;
}

export function finalizeQueue(): Queue<FinalizeJob> {
  if (finalize === null) {
    finalize = new Queue<FinalizeJob>(QUEUE_FINALIZE, {
      connection: redisConnection(),
      defaultJobOptions: JOB_OPTIONS,
    });
  }
  return finalize;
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

export function enqueueRender(payload: RendersJob): Promise<unknown> {
  return (rendersOverride ?? rendersQueue()).add("run", payload);
}

export function enqueueFinalize(payload: FinalizeJob): Promise<unknown> {
  return (finalizeOverride ?? finalizeQueue()).add("collect", payload);
}

export function setQueuesForTest(
  r: Enqueuer<RendersJob> | null,
  f: Enqueuer<FinalizeJob> | null
): void {
  rendersOverride = r;
  finalizeOverride = f;
}

export async function closeQueues(): Promise<void> {
  await renders?.close();
  await finalize?.close();
  await connection?.quit();
  renders = null;
  finalize = null;
  connection = null;
}
