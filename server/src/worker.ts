import { cpus } from "node:os";
import { Worker } from "bullmq";
import { connectDB } from "./config/db.js";
import {
  type FinalizeJob,
  QUEUE_FINALIZE,
  QUEUE_RENDERS,
  type RendersJob,
  redisConnection,
} from "./config/queues.js";
import { Manager as RenderJobManager } from "./renderJobs/manager.js";

/**
 * Queue entrypoint. Two workers on two queues: `renders` submits paid
 * vendor calls and is capped at VENDOR_MAX_CONCURRENCY (an env var — it is
 * how throughput gets bought); `finalize` runs FFmpeg and is capped at the
 * core count. A reconciler tick sweeps for steps the webhook never
 * reported, which is also how a dev machine with no public URL gets its
 * results.
 */
const RECONCILE_EVERY_MS = 60 * 1000;

await connectDB();
const connection = redisConnection();

const vendorConcurrency = Number(process.env.VENDOR_MAX_CONCURRENCY ?? 2);

const renders = new Worker<RendersJob>(
  QUEUE_RENDERS,
  async (job) => {
    await RenderJobManager.runNextStep(job.data.jobId);
  },
  { connection, concurrency: vendorConcurrency }
);

const finalize = new Worker<FinalizeJob>(
  QUEUE_FINALIZE,
  async (job) => {
    await RenderJobManager.collectStep(job.data.stepId);
  },
  { connection, concurrency: Math.max(1, cpus().length) }
);

for (const w of [renders, finalize]) {
  w.on("failed", (job, err) => console.error(`[${w.name}] job ${job?.id} failed: ${err.message}`));
  w.on("error", (err) => console.error(`[${w.name}] ${err.message}`));
}

const reconciler = setInterval(() => {
  RenderJobManager.reconcile()
    .then(({ polled, timedOut }) => {
      if (polled > 0 || timedOut > 0)
        console.log(`[reconcile] polled ${polled}, timed out ${timedOut}`);
    })
    .catch((err: unknown) =>
      console.error(`[reconcile] ${err instanceof Error ? err.message : err}`)
    );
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
