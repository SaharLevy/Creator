import { cpus } from "node:os";
import { Worker } from "bullmq";
import { Types } from "mongoose";
import { Manager as CharacterManager } from "./characters/manager.js";
import { connectDB } from "./config/db.js";
import {
  type FinalizeJob,
  QUEUE_FINALIZE,
  QUEUE_RENDERS,
  type RendersJob,
  redisConnection,
} from "./config/queues.js";
import { Manager as ProjectManager } from "./projects/manager.js";
import { Manager as RenderJobManager } from "./renderJobs/manager.js";

/**
 * Queue entrypoint. Two workers on two queues: `renders` submits paid
 * vendor calls and is capped at VENDOR_MAX_CONCURRENCY (an env var — it is
 * how throughput gets bought); `finalize` runs FFmpeg and is capped at the
 * core count. A reconciler tick sweeps for steps the webhook never
 * reported (also how a dev machine with no public URL gets its results),
 * work orphaned by a failed write or a lost queue entry, and characters
 * past their retention window.
 */
const RECONCILE_EVERY_MS = 60 * 1000;

await connectDB();
const connection = redisConnection();

const vendorConcurrency = Number(process.env.VENDOR_MAX_CONCURRENCY ?? 2);

const renders = new Worker<RendersJob>(
  QUEUE_RENDERS,
  async (job) => {
    await RenderJobManager.runNextStep(new Types.ObjectId(job.data.jobId));
  },
  { connection, concurrency: vendorConcurrency }
);

const finalize = new Worker<FinalizeJob>(
  QUEUE_FINALIZE,
  async (job) => {
    await RenderJobManager.collectStep(new Types.ObjectId(job.data.stepId));
  },
  { connection, concurrency: Math.max(1, cpus().length) }
);

for (const w of [renders, finalize]) {
  w.on("failed", (job, err) => console.error(`[${w.name}] job ${job?.id} failed: ${err.message}`));
  w.on("error", (err) => console.error(`[${w.name}] ${err.message}`));
}

/**
 * One tick, every sweep. Each only touches records older than its own
 * cutoff and is safe to run twice, so an overlapping tick costs queries,
 * not correctness. One sweep failing doesn't stop the others.
 */
async function sweep(): Promise<void> {
  const sweeps: Array<[string, () => Promise<unknown>]> = [
    ["jobs", () => RenderJobManager.reconcile()],
    ["orphanCharacters", () => CharacterManager.failOrphans()],
    ["orphanProjects", () => ProjectManager.failOrphans()],
    ["purged", () => CharacterManager.purgeDeleted()],
  ];
  for (const [name, run] of sweeps) {
    try {
      const outcome = await run();
      if (outcome !== 0) console.log(`[reconcile] ${name} ${JSON.stringify(outcome)}`);
    } catch (err) {
      console.error(`[reconcile] ${name}: ${err instanceof Error ? err.message : err}`);
    }
  }
}

const reconciler = setInterval(() => {
  void sweep();
}, RECONCILE_EVERY_MS);

console.log(`Worker up: renders x${vendorConcurrency}, finalize x${Math.max(1, cpus().length)}`);

async function shutdown(): Promise<void> {
  clearInterval(reconciler);
  await Promise.all([renders.close(), finalize.close()]);
  await connection.quit();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
