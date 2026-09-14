import { Queue } from "bullmq";
import { Redis } from "ioredis";

/**
 * Two queues, not one. `renders` submits paid vendor calls and its limit is
 * the vendor's concurrency cap — I/O-bound, it fires a request and waits.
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
      defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 5000 } },
    });
  }
  return renders;
}

export function finalizeQueue(): Queue<FinalizeJob> {
  if (finalize === null) {
    finalize = new Queue<FinalizeJob>(QUEUE_FINALIZE, {
      connection: redisConnection(),
      defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 5000 } },
    });
  }
  return finalize;
}

/**
 * Tests replace the queues with these so nothing needs Redis. The manager
 * only ever calls `add`, so that is all a fake has to provide.
 */
export interface Enqueuer<T> {
  add(name: string, data: T, opts?: { jobId?: string }): Promise<unknown>;
}

let rendersOverride: Enqueuer<RendersJob> | null = null;
let finalizeOverride: Enqueuer<FinalizeJob> | null = null;

export function enqueueRender(data: RendersJob): Promise<unknown> {
  return (rendersOverride ?? rendersQueue()).add("run", data, { jobId: `render:${data.jobId}` });
}

export function enqueueFinalize(data: FinalizeJob): Promise<unknown> {
  return (finalizeOverride ?? finalizeQueue()).add("collect", data, {
    jobId: `finalize:${data.stepId}`,
  });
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
