import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  characterStatusSchema,
  failureCodeSchema,
  projectStatusSchema,
  renderJobKindSchema,
  renderJobStatusSchema,
} from "@creator/shared";
import type { Types } from "mongoose";
import { Repo as CharacterRepo } from "../characters/repo.js";
import type { CharacterDoc } from "../characters/types.js";
import { enqueueFinalize, enqueueReExport, enqueueRender } from "../config/queues.js";
import { Manager as LedgerManager } from "../creditLedger/manager.js";
import type { Charge } from "../creditLedger/types.js";
import { isLocalProcessFailure } from "../media/exec.js";
import { type OverlaySpec, posterFrame, renderExport } from "../media/overlay.js";
import { probeDuration } from "../media/probe.js";
import { type SheetKeys, sheetStorageKeys, splitSheet } from "../media/sheetSplit.js";
import { Repo as ProjectRepo } from "../projects/repo.js";
import type { MadeWith, OverlayConfig, ProjectDoc } from "../projects/types.js";
import { renderStepStatusSchema, renderStepTypeSchema } from "../renderSteps/model.js";
import { Repo as StepRepo } from "../renderSteps/repo.js";
import type { CompletedFields, RenderStepDoc, SubmittedFields } from "../renderSteps/types.js";
import { getStorage } from "../storage/index.js";
import type { OverlayDefaults } from "../templates/types.js";
import { downloadToFile } from "../utils/download.js";
import { toIdString } from "../utils/ids.js";
import { messageOf } from "../utils/messageOf.js";
import {
  getProvider,
  jobStateSchema,
  resultKindSchema,
  sheetQualitySchema,
} from "../video/index.js";
import type {
  ImageResult,
  JobRef,
  JobState,
  JobStatus,
  Submitted,
  VideoProvider,
  VideoResult,
  WebhookEvent,
} from "../video/provider.js";
import { buildEditPrompt } from "./prompt.js";
import { Repo } from "./repo.js";
import {
  activeStatusSchema,
  type ExpiryOutcome,
  expiryOutcomeSchema,
  type FailureCode,
  type ReconcileResult,
  type RenderJobDoc,
  type RenderJobStatusResponse,
  type SheetJobDoc,
  type VideoJobDoc,
  type WebhookOutcome,
  webhookOutcomeSchema,
} from "./types.js";

/**
 * The job lifecycle, called from three places: the API (create), the
 * `renders` worker (runNextStep), and the `finalize` worker (collectStep).
 * The webhook and the reconciler only ever enqueue or fail — they never do
 * a step's work themselves.
 *
 *   create ─▶ renders: runNextStep ─▶ vendor ─▶ webhook/reconciler
 *                 ▲                                    │
 *                 └──── finalize: collectStep ◀────────┘
 *
 * Every step's input is the previous step's artifact. `runNextStep` finds
 * the lowest unfinished step and either submits it to the vendor (edit,
 * sheet) or hands it to finalize (ffmpeg). `collectStep` reads the result,
 * stores the artifact, and re-enqueues the job for its next step.
 *
 * Any of these can run twice for the same step: a duplicate webhook, a
 * reconciler retry, a worker that crashed after the work but before the
 * write. Each takes a claim on the step first (`renderSteps/repo.ts`), so
 * the second run finds the claim gone and does nothing. Outputs go to keys
 * fixed by the job, so a re-run overwrites with the same bytes instead of
 * adding more.
 */

const MINUTE_MS = 60 * 1000;
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 4;
const DURATION_TOLERANCE_SECONDS = 0.1;
const SHEET_SIZE = { width: 3840, height: 2160 } as const;

/** A submitted step with no webhook after this long is polled. */
const POLL_AFTER_MS = 2 * MINUTE_MS;
/**
 * How long a render may run at the vendor. Past this since submit the
 * vendor is asked how it stands. One it reports running is failed only
 * once it has also had `VENDOR_QUEUE_TIMEOUT_MS`: we don't know when it
 * left the vendor's queue, so time it may have spent waiting there isn't
 * counted against it.
 */
const VENDOR_TIMEOUT_MS = 20 * MINUTE_MS;
/**
 * A step still waiting in the vendor's own queue is given longer: fal
 * queues requests past the account's concurrency cap, and a paid render
 * mustn't be thrown away for waiting.
 */
const VENDOR_QUEUE_TIMEOUT_MS = 60 * MINUTE_MS;
/**
 * A step we can't get any status for is given longest: the render may be
 * done and billed while the vendor's status API is down, and failing it
 * would throw the result away.
 */
const STATUS_UNREADABLE_TIMEOUT_MS = 6 * 60 * MINUTE_MS;
/** A submit claim this old means the worker died mid-call. Failed, never resubmitted. */
const SUBMIT_CLAIM_TIMEOUT_MS = 5 * MINUTE_MS;
/** A collect claim this old means the worker died mid-collect. Released, so it runs again. */
const COLLECT_CLAIM_TIMEOUT_MS = 10 * MINUTE_MS;
/**
 * A queued step idle this long lost its queue entry; it is enqueued again.
 * It is never failed for waiting: the reconciler runs in the worker
 * process, so a step can only sit this long while the workers were down,
 * and they're back by the time this runs.
 */
const REQUEUE_AFTER_MS = 5 * MINUTE_MS;
/**
 * Storing a result the vendor already delivered is tried this many times
 * before the job fails as `collect_failed`. The retries are spaced by
 * `COLLECT_RETRY_BACKOFF_MS`, well inside the ~24h a vendor output URL lives.
 */
const MAX_COLLECT_FAILURES = 3;
/**
 * After a storing failure the step waits this long, times the failures so
 * far, before it is collected again: 10 then 20 minutes, so a short storage
 * outage doesn't use up every retry in three minutes.
 */
const COLLECT_RETRY_BACKOFF_MS = 10 * MINUTE_MS;
/**
 * A status read that fails is the vendor's API being down, not a storing
 * failure, so it never counts toward `MAX_COLLECT_FAILURES` and is simply
 * polled again. A delivered result still not stored this long after the
 * vendor reported it done is given up as `collect_failed`, well before its
 * ~24h URL expires.
 */
const DELIVERED_GIVE_UP_MS = 6 * 60 * MINUTE_MS;
/** Recording a submit the vendor accepted is tried this often, this far apart. */
const RECORD_SUBMIT_ATTEMPTS = 3;
const RECORD_SUBMIT_RETRY_MS = 1000;

/**
 * A collect that would fail the same way every time: the vendor's file
 * can't be read, the result is the wrong kind, the step can't be asked
 * about (never submitted, or submitted on another vendor), or ffmpeg ran
 * and rejected its input. It fails the job at once, as `vendor_failed` or
 * `ffmpeg_error`. Any other error is taken as passing (a database blip, a
 * storage outage) and never fails the job by itself: the claim is left
 * held, and the reconciler releases it and counts a failure.
 */
class PermanentError extends Error {}

/** The vendor call itself failed: the request was refused, or never reached it. */
class VendorSubmitError extends Error {}

const UNREADABLE_OUTPUT = "The vendor's output can't be read";
const OVERLAY_FAILED = "The overlay failed";

const SHEET_PROMPT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../prompts/sheet.txt"
);

export class Manager {
  /**
   * Called after `ProjectRepo.claimForRender`, which already moved the
   * project to `rendering`. Three writes with no transaction: job, steps,
   * queue entry. If the job write fails, the project is left `rendering`
   * with no job, and `ProjectManager.failOrphans` frees it. If the steps
   * write fails, `reconcile` fails the stepless job as `stalled`. A lost
   * queue entry is re-enqueued by `reconcile`. The job takes its id from
   * the charge, so a charge with no job is found and refunded by
   * `LedgerManager.settle`.
   */
  static async createVideoJob(
    project: ProjectDoc,
    characters: CharacterDoc[],
    charge: Charge
  ): Promise<VideoJobDoc> {
    const job = await Repo.createVideoJob({
      _id: charge.jobId,
      creditsHeld: charge.credits,
      projectId: project._id,
      userId: project.userId,
      provider: getProvider().name,
      sourceVideoKey: project.pipelineSnapshot.sourceVideoKey,
      characters: characters.map((c) => ({ characterId: c._id, sheetKeys: [...c.sheetKeys] })),
    });
    await StepRepo.createMany(
      project.pipelineSnapshot.steps.map((step, stepIndex) => ({
        jobId: job._id,
        stepIndex,
        type: step.type,
      }))
    );
    await enqueueRender({ jobId: toIdString(job._id) });
    return job;
  }

  /**
   * The free redraw, called after `ProjectRepo.claimForOverlay` moved the
   * project to `rendering`. A job with one step: the pipeline's last FFmpeg
   * step, under its own index so collect finds that step's overlay defaults.
   * No vendor call, so the step is handed to collect at once, on the
   * `reexport` queue. `characters` is copied from the project's newest job:
   * a re-export sends no faces, and the record still says whose are in it.
   * The job is marked `processing` here, since no vendor submit will do it.
   * Same recovery as `createVideoJob`; a step left `queued` or a lost queue
   * entry is picked up by `reconcile` and collected on `finalize` instead.
   */
  static async createReExportJob(project: ProjectDoc, jobId: Types.ObjectId): Promise<VideoJobDoc> {
    if (!project.masterKey) throw new Error(`Project ${project._id} has no master to redraw`);
    const stepIndex = project.pipelineSnapshot.steps.findLastIndex(
      (s) => s.type === renderStepTypeSchema.enum.ffmpeg
    );
    if (stepIndex < 0) throw new Error(`Project ${project._id} has no overlay step`);
    const previous = await Repo.findLatestByProject(project._id, project.userId);
    const job = await Repo.createVideoJob({
      _id: jobId,
      projectId: project._id,
      userId: project.userId,
      provider: getProvider().name,
      sourceVideoKey: project.masterKey,
      characters: previous.characters.map((c) => ({
        characterId: c.characterId,
        sheetKeys: [...c.sheetKeys],
      })),
    });
    const [step] = await StepRepo.createMany([
      { jobId: job._id, stepIndex, type: renderStepTypeSchema.enum.ffmpeg },
    ]);
    if (step && (await StepRepo.handToFinalize(step._id))) {
      await enqueueReExport({ stepId: toIdString(step._id) });
    }
    await Repo.markProcessing(job._id);
    return job;
  }

  /**
   * The character is already `pending`: a new one by schema default, a
   * regenerated one by `CharacterRepo.claimForSheet`. The generation this
   * sheet will become is fixed here, on the job. Same recovery as
   * `createVideoJob`: no job means `CharacterManager.failOrphans` fails the
   * pending character, no steps means `reconcile` fails the job, and a
   * charge with no job is refunded by `LedgerManager.settle`.
   */
  static async createSheetJob(
    character: CharacterDoc,
    photoKeys: string[],
    charge: Charge
  ): Promise<SheetJobDoc> {
    const newGeneration =
      character.sheetKeys.length > 0 ? character.generation + 1 : character.generation;
    const job = await Repo.createSheetJob({
      _id: charge.jobId,
      creditsHeld: charge.credits,
      characterId: character._id,
      userId: character.userId,
      provider: getProvider().name,
      photoKeys,
      newGeneration,
    });
    await StepRepo.createMany([
      { jobId: job._id, stepIndex: 0, type: renderStepTypeSchema.enum.sheet },
    ]);
    await enqueueRender({ jobId: toIdString(job._id) });
    return job;
  }

  /**
   * `renders` worker. Looks at the lowest step not yet completed and acts
   * only if it is still `queued`; anything else is in flight or finished,
   * and belongs to whoever holds it. A submit that fails is never retried,
   * since the vendor may have the request: `vendor_failed` when the vendor
   * call itself failed, `stalled` when our side did, before the call
   * (signing URLs, reading the prompt) or after it (recording the request).
   */
  static async runNextStep(jobId: Types.ObjectId): Promise<void> {
    const job = await Repo.findById(jobId);
    if (!isActive(job)) return;

    const steps = await StepRepo.listByJob(job._id);
    if (steps.length === 0) return;
    const step = steps.find((s) => s.status !== renderStepStatusSchema.enum.completed);
    if (!step) {
      await Manager.completeJob(job, steps);
      return;
    }
    if (step.status !== renderStepStatusSchema.enum.queued) return;

    if (step.type === renderStepTypeSchema.enum.ffmpeg) {
      if (await StepRepo.handToFinalize(step._id)) {
        await enqueueFinalize({ stepId: toIdString(step._id) });
      }
      return;
    }

    const claimed = await StepRepo.claimForSubmit(step._id);
    if (!claimed) return;
    try {
      await Manager.submit(job, claimed);
      await Repo.markProcessing(job._id);
    } catch (err) {
      const code =
        err instanceof VendorSubmitError
          ? failureCodeSchema.enum.vendor_failed
          : failureCodeSchema.enum.stalled;
      await Manager.failStep(job, claimed, code, messageOf(err));
    }
  }

  /** `finalize` worker. Reads a finished step's result and moves the job on. */
  static async collectStep(stepId: Types.ObjectId): Promise<void> {
    const found = await StepRepo.findById(stepId);
    const job = await Repo.findById(found.jobId);
    if (!isActive(job)) return;
    const step = await StepRepo.claimForCollect(found._id);
    if (!step) return;
    if (step.collectFailures >= MAX_COLLECT_FAILURES) {
      await Manager.giveUpCollect(job, step, "Collect kept failing; last attempt never finished");
      return;
    }
    const deliveredFor = Date.now() - (step.deliveredAt?.getTime() ?? Date.now());
    if (deliveredFor > DELIVERED_GIVE_UP_MS) {
      const hours = Math.round(deliveredFor / (60 * MINUTE_MS));
      await Manager.giveUpCollect(job, step, `Delivered ${hours} h ago and never stored`);
      return;
    }

    const scratch = await mkdtemp(join(tmpdir(), `creator-${job._id}-`));
    try {
      if (
        job.kind === renderJobKindSchema.enum.render &&
        step.type === renderStepTypeSchema.enum.ffmpeg
      ) {
        await Manager.releaseOnFailure(job, step, () => Manager.collectFfmpeg(job, step, scratch));
      } else {
        await Manager.collectVendor(job, step, scratch);
      }
    } catch (err) {
      if (!(err instanceof PermanentError)) throw err;
      const code =
        step.type === renderStepTypeSchema.enum.ffmpeg
          ? failureCodeSchema.enum.ffmpeg_error
          : failureCodeSchema.enum.vendor_failed;
      await Manager.failStep(job, step, code, messageOf(err));
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /**
   * A delivery names a vendor request id and nothing we trust beyond that:
   * the step is looked up and finalize asks the vendor for the result
   * itself. Unknown ids and already-finished steps are acknowledged and
   * dropped — returning anything but 200 only earns a retry. So is a
   * delivered step retrying after a failed store: the reconciler spaces
   * those retries out, and a late delivery mustn't skip the wait.
   */
  static async onWebhook(event: WebhookEvent): Promise<WebhookOutcome> {
    const step = await StepRepo.findByVendorRequestId(event.providerJobId);
    if (!step) return webhookOutcomeSchema.enum.unknown;
    if (step.status !== renderStepStatusSchema.enum.submitted || isBackingOff(step)) {
      return webhookOutcomeSchema.enum.ignored;
    }
    await enqueueFinalize({ stepId: toIdString(step._id) });
    return webhookOutcomeSchema.enum.enqueued;
  }

  /**
   * The sweeper, once a minute from the worker. Every check only looks at
   * records older than its cutoff, and every action is safe to repeat:
   *
   * - submitted and quiet → polled (the webhook may be lost, or dev has no
   *   public URL). Past the vendor timeout the vendor is asked first; only a
   *   render it still reports as unfinished is failed.
   * - claimed for submit and abandoned → failed as `stalled`. The vendor may
   *   have the request, so submitting again could charge twice.
   * - claimed for collect and abandoned → released and counted as a collect
   *   failure, then collected again after a backoff that grows with the count.
   *   A step whose result the vendor delivered (`deliveredAt`) is never
   *   timed out; it waits for collect to store it or give up.
   * - queued and idle → its queue entry was lost, so it is enqueued again.
   *   A job whose steps are all done is enqueued too, so it completes.
   * - active, but its current step failed a while ago → failing the job
   *   threw part-way (a storage outage while deleting a sheet's files) or
   *   the worker died between the two writes. Failed now as `stalled`.
   *
   * A record whose repair throws is logged and left for the next sweep; it
   * doesn't stop the records after it.
   */
  static async reconcile(now = new Date()): Promise<ReconcileResult> {
    const result: ReconcileResult = {
      polled: 0,
      timedOut: 0,
      requeued: 0,
      stalled: 0,
      released: 0,
    };
    const ago = (ms: number) => new Date(now.getTime() - ms);

    await forEachLogged(await StepRepo.listSubmittedBefore(ago(POLL_AFTER_MS)), async (step) => {
      if (isBackingOff(step) && step.claimedAt) {
        const backoff = COLLECT_RETRY_BACKOFF_MS * step.collectFailures;
        if (now.getTime() - step.claimedAt.getTime() < backoff) return;
      }
      const age = now.getTime() - (step.submittedAt?.getTime() ?? now.getTime());
      const outcome =
        age > VENDOR_TIMEOUT_MS && step.type !== renderStepTypeSchema.enum.ffmpeg
          ? await Manager.expireIfUnfinished(step, age)
          : expiryOutcomeSchema.enum.poll;
      if (outcome === expiryOutcomeSchema.enum.poll) {
        await enqueueFinalize({ stepId: toIdString(step._id) });
        result.polled += 1;
      } else if (outcome === expiryOutcomeSchema.enum.timedOut) {
        result.timedOut += 1;
      }
    });

    const abandonedSubmits = await StepRepo.listClaimedBefore(
      renderStepStatusSchema.enum.submitting,
      ago(SUBMIT_CLAIM_TIMEOUT_MS)
    );
    await forEachLogged(abandonedSubmits, async (step) => {
      const job = await Repo.findById(step.jobId);
      const detail = "Worker stopped during the vendor call";
      if (await Manager.failStep(job, step, failureCodeSchema.enum.stalled, detail)) {
        result.stalled += 1;
      }
    });

    const abandonedCollects = await StepRepo.listClaimedBefore(
      renderStepStatusSchema.enum.collecting,
      ago(COLLECT_CLAIM_TIMEOUT_MS)
    );
    await forEachLogged(abandonedCollects, async (step) => {
      if (await StepRepo.releaseAfterFailure(step)) result.released += 1;
    });

    await forEachLogged(await Repo.listActiveBefore(ago(REQUEUE_AFTER_MS)), async (job) => {
      const steps = await StepRepo.listByJob(job._id);
      if (steps.length === 0) {
        await Manager.failJob(job, failureCodeSchema.enum.stalled, "Job was created without steps");
        result.stalled += 1;
        return;
      }
      const step = steps.find((s) => s.status !== renderStepStatusSchema.enum.completed);
      if (step?.status === renderStepStatusSchema.enum.failed) {
        const failedFor = now.getTime() - (step.finishedAt ?? now).getTime();
        if (failedFor <= REQUEUE_AFTER_MS) return;
        await Manager.failJob(
          job,
          failureCodeSchema.enum.stalled,
          `Step ${step.stepIndex} failed but the job was left active: ${step.error ?? "no detail"}`
        );
        result.stalled += 1;
        return;
      }
      if (step && step.status !== renderStepStatusSchema.enum.queued) return;
      const previous = step ? steps[step.stepIndex - 1] : steps.at(-1);
      const idle = now.getTime() - (previous?.finishedAt ?? job.createdAt).getTime();
      if (idle > REQUEUE_AFTER_MS) {
        await enqueueRender({ jobId: toIdString(job._id) });
        result.requeued += 1;
      }
    });
    return result;
  }

  /**
   * A submitted step past the vendor timeout. The vendor is asked before
   * anything is failed: a finished or failed render is handed to collect
   * like any other, so a result we paid for is never thrown away. Only a
   * render still unfinished past its limit is failed. A status we can't
   * read (`state` stays null) gets the longest limit. A step submitted on
   * another vendor is handed to collect, which fails it with that reason.
   */
  private static async expireIfUnfinished(
    step: RenderStepDoc,
    age: number
  ): Promise<ExpiryOutcome> {
    const job = await Repo.findById(step.jobId);
    if (!isActive(job) || step.deliveredAt) return expiryOutcomeSchema.enum.poll;
    let state: JobState | null;
    try {
      state = (await providerFor(job).getStatus(jobRefOf(step))).state;
    } catch (err) {
      if (err instanceof PermanentError) return expiryOutcomeSchema.enum.poll;
      state = null;
    }
    if (state === jobStateSchema.enum.done || state === jobStateSchema.enum.failed) {
      return expiryOutcomeSchema.enum.poll;
    }
    const limit =
      state === jobStateSchema.enum.running
        ? VENDOR_QUEUE_TIMEOUT_MS + VENDOR_TIMEOUT_MS
        : state === jobStateSchema.enum.pending
          ? VENDOR_QUEUE_TIMEOUT_MS
          : STATUS_UNREADABLE_TIMEOUT_MS;
    if (age <= limit) return expiryOutcomeSchema.enum.wait;
    const detail = `No result after ${Math.round(age / MINUTE_MS)} min`;
    const failed = await Manager.failStep(job, step, failureCodeSchema.enum.vendor_timeout, detail);
    return failed ? expiryOutcomeSchema.enum.timedOut : expiryOutcomeSchema.enum.wait;
  }

  /**
   * Fails the step, then the job. The step write is conditional on the step
   * as the caller saw it: if it moved since, someone else holds it, nothing
   * is failed, and this returns false.
   */
  private static async failStep(
    job: RenderJobDoc,
    step: RenderStepDoc,
    code: FailureCode,
    detail: string
  ): Promise<boolean> {
    if (!(await StepRepo.markFailed(step, detail))) return false;
    await Manager.failJob(job, code, detail);
    return true;
  }

  /**
   * Completes the step and moves the job on. A write that finds the claim
   * gone enqueues nothing: whoever took the claim moves the job instead.
   */
  private static async completeStep(
    job: RenderJobDoc,
    step: RenderStepDoc,
    fields: CompletedFields
  ): Promise<void> {
    if (await StepRepo.markCompleted(step, fields)) {
      await enqueueRender({ jobId: toIdString(job._id) });
    }
  }

  /**
   * Fails the job and reflects it on the project or character. For a sheet
   * job, any files written for the generation it was making are deleted
   * first, unless that generation already became the character's sheet: the
   * purge only knows generations a character reached, so files of one it
   * never reached would stay forever. First, so a crash part-way leaves the
   * job active for the reconciler rather than failed with files nobody will
   * clean. Safe to repeat.
   *
   * A paid job is refunded in full last, after the project or character
   * shows the failure: a refund that throws must not leave them `rendering`
   * or `pending` for an orphan sweep to fail with the wrong reason. A
   * refund that doesn't land is caught by `LedgerManager.settle`.
   */
  static async failJob(job: RenderJobDoc, code: FailureCode, detail: string | null): Promise<void> {
    if (job.kind === renderJobKindSchema.enum.sheet) {
      const character = await CharacterRepo.findForJob(job.characterId, job.userId);
      const keys = sheetStorageKeys(job.characterId.toString(), job.newGeneration);
      if (character?.sheetKeys[0] !== keys.panels[0]) await Manager.deleteSheetFiles(keys);
    }
    const refused = code === failureCodeSchema.enum.nsfw;
    const failed = await Repo.markFailed(
      job._id,
      refused ? renderJobStatusSchema.enum.nsfw : renderJobStatusSchema.enum.failed,
      code,
      detail
    );
    if (!failed) return;
    if (job.kind === renderJobKindSchema.enum.render) {
      const project = await ProjectRepo.setStatus(
        job.projectId,
        projectStatusSchema.enum.failed,
        code
      );
      if (project) await Manager.deleteFailedFiles(job, project);
    } else {
      await CharacterRepo.setStatus(
        job.characterId,
        refused ? characterStatusSchema.enum.rejected : characterStatusSchema.enum.failed
      );
    }
    if (failed.creditsHeld > 0) {
      await LedgerManager.refund(failed.userId, { jobId: failed._id, credits: failed.creditsHeld });
    }
  }

  /**
   * A failed video job's own folder: a master holds the user's face, and
   * the project never pointed at it. Kept if it did — a job can fail after
   * its outputs were saved. After the project shows the failure, so no
   * `setOutputs` of this job can land in between; before the refund, which
   * may throw. Never throws: logged, since the failure is recorded and a
   * leftover goes with the project's folder. `project` is as `setStatus`
   * left it; a deleted project took the folder with it.
   */
  private static async deleteFailedFiles(job: VideoJobDoc, project: ProjectDoc): Promise<void> {
    const folder = `projects/${job.projectId}/${job._id}/`;
    try {
      const keys = [project.masterKey, project.exportKey, project.posterKey];
      if (!keys.some((key) => key?.startsWith(folder))) await getStorage().deletePrefix(folder);
    } catch (err) {
      console.error(`Job ${job._id}: failed job's files not deleted: ${messageOf(err)}`);
    }
  }

  private static async submit(job: RenderJobDoc, step: RenderStepDoc): Promise<void> {
    const provider = providerFor(job);
    const storage = getStorage();
    const webhookUrl = process.env.VENDOR_WEBHOOK_URL ?? null;
    let prompt: string;
    let send: () => Promise<Submitted>;

    if (job.kind === renderJobKindSchema.enum.sheet) {
      const photoUrls = await Promise.all(
        job.photoKeys.map((k) => storage.signedGetUrl(k, SIGNED_URL_TTL_SECONDS))
      );
      const sheetPrompt = await readFile(SHEET_PROMPT_PATH, "utf8");
      prompt = sheetPrompt;
      send = () =>
        provider.submitSheet(
          {
            photoUrls,
            prompt: sheetPrompt,
            size: SHEET_SIZE,
            quality: sheetQualitySchema.enum.high,
          },
          webhookUrl
        );
    } else {
      const project = await Manager.projectOf(job);
      const pipelineStep = project.pipelineSnapshot.steps[step.stepIndex];
      if (pipelineStep?.promptTemplate == null) {
        throw new Error(`Step ${step.stepIndex} of job ${job._id} has no prompt template`);
      }
      const fieldValues = Object.fromEntries(madeWith(project).fieldValues);
      const built = buildEditPrompt(pipelineStep.promptTemplate, job.characters, fieldValues);
      const sourceVideoUrl = await storage.signedGetUrl(job.sourceVideoKey, SIGNED_URL_TTL_SECONDS);
      const referenceImageUrls = await Promise.all(
        built.referenceKeys.map((k) => storage.signedGetUrl(k, SIGNED_URL_TTL_SECONDS))
      );
      prompt = built.prompt;
      send = () =>
        provider.submitEdit(
          {
            sourceVideoUrl,
            referenceImageUrls,
            prompt: built.prompt,
            durationSeconds: project.pipelineSnapshot.durationSeconds,
            resolution: project.pipelineSnapshot.resolution,
            aspectRatio: project.pipelineSnapshot.aspectRatio,
            audio: project.pipelineSnapshot.audio,
            seed: project.pipelineSnapshot.seed,
          },
          webhookUrl
        );
    }

    const submitted = await vendorSubmit(send);
    await Manager.recordSubmit(step, {
      model: submitted.model,
      vendorRequestId: submitted.providerJobId,
      prompt,
      estimatedCostUsd: submitted.estimatedCostUsd,
    });
  }

  /**
   * The vendor has the request and will bill for it. If the step moved
   * while we were submitting (the reconciler failed it as abandoned), the
   * write finds nothing. A write that throws is tried again, a second
   * apart: it is conditional, so repeating it is safe, and giving up loses
   * a render we're paying for. If it never lands, the request id is logged
   * either way so the orphaned render can be found in the vendor's dashboard.
   * A retry that finds nothing to write may be one whose earlier try did
   * land with its reply lost; the step is read back before calling it lost.
   */
  private static async recordSubmit(step: RenderStepDoc, fields: SubmittedFields): Promise<void> {
    const request = `[submit] step ${step._id}: vendor request ${fields.vendorRequestId}`;
    for (let attempt = 1; ; attempt += 1) {
      try {
        if (await StepRepo.markSubmitted(step._id, fields)) return;
        const current = await StepRepo.findById(step._id);
        if (current.vendorRequestId !== fields.vendorRequestId) {
          console.error(`${request} is orphaned, the step moved during submit`);
        }
        return;
      } catch (err) {
        if (attempt >= RECORD_SUBMIT_ATTEMPTS) {
          console.error(`${request} may be orphaned, recording it failed: ${messageOf(err)}`);
          throw err;
        }
        await sleep(RECORD_SUBMIT_RETRY_MS);
      }
    }
  }

  /**
   * Asks the vendor how the step went. Not done yet, or the status can't be
   * read: the claim is released, not counted as a failure, and the
   * reconciler polls again (a delivered step gives up after
   * `DELIVERED_GIVE_UP_MS`). Failed: the job fails with the vendor's reason.
   * Done: the result is stored, and a storing failure from here on is ours,
   * not the vendor's (`storeOrRetry`).
   */
  private static async collectVendor(
    job: RenderJobDoc,
    step: RenderStepDoc,
    scratch: string
  ): Promise<void> {
    const ref = jobRefOf(step);
    const provider = providerFor(job);
    let status: JobStatus;
    try {
      status = await provider.getStatus(ref);
    } catch (err) {
      console.error(
        `[collect] step ${step._id}: status check failed, will retry: ${messageOf(err)}`
      );
      await StepRepo.releaseCollect(step);
      return;
    }
    if (
      status.state === jobStateSchema.enum.pending ||
      status.state === jobStateSchema.enum.running
    ) {
      await StepRepo.releaseCollect(step);
      return;
    }
    if (status.state === jobStateSchema.enum.failed) {
      const code = status.refused
        ? failureCodeSchema.enum.nsfw
        : failureCodeSchema.enum.vendor_failed;
      await Manager.failStep(job, step, code, status.reason);
      return;
    }

    const result = status;
    if (job.kind === renderJobKindSchema.enum.sheet) {
      if (result.kind !== resultKindSchema.enum.image) {
        throw new PermanentError(`Sheet job ${job._id} got a ${result.kind}`);
      }
      await Manager.storeOrRetry(job, step, () => Manager.storeSheet(job, step, result, scratch));
      return;
    }
    if (result.kind !== resultKindSchema.enum.video) {
      throw new PermanentError(`Render job ${job._id} got a ${result.kind}`);
    }
    await Manager.storeOrRetry(job, step, () => Manager.storeMaster(job, step, result, scratch));
  }

  /**
   * The vendor delivered and billed, so a failure while storing is ours:
   * download, storage, a tool that never ran. The step is released to be collected
   * again, so a passing storage error never throws away a paid result. Once
   * `MAX_COLLECT_FAILURES` is reached the job fails as `collect_failed`,
   * which is refunded like `ffmpeg_error`, not like a vendor failure.
   * Called only once the result's kind matched the job, so this is where the
   * step is marked delivered. `step` is the claimed document, so its
   * `collectFailures` is current.
   */
  private static async storeOrRetry(
    job: RenderJobDoc,
    step: RenderStepDoc,
    store: () => Promise<void>
  ): Promise<void> {
    const delivered = step.deliveredAt ? step : ((await StepRepo.markDelivered(step)) ?? step);
    await Manager.releaseOnFailure(job, delivered, store);
  }

  /**
   * Runs `work` on a claimed step. A failure that isn't permanent (a passing
   * storage or database error) releases the claim at once and counts it,
   * rather than holding it until the reconciler's collect timeout. Once
   * `MAX_COLLECT_FAILURES` is reached the step gives up (`giveUpCollect`).
   */
  private static async releaseOnFailure(
    job: RenderJobDoc,
    step: RenderStepDoc,
    work: () => Promise<void>
  ): Promise<void> {
    try {
      await work();
    } catch (err) {
      if (err instanceof PermanentError) throw err;
      const detail = `storing failed: ${messageOf(err)}`;
      if (step.collectFailures + 1 < MAX_COLLECT_FAILURES) {
        console.error(`[collect] step ${step._id}: ${detail}, will retry`);
        await StepRepo.releaseAfterFailure(step);
        return;
      }
      await Manager.giveUpCollect(job, step, detail);
    }
  }

  /**
   * Collecting ran out of retries, and the step and job fail. The code says
   * whose fault it was: `ffmpeg_error` for an overlay step, `collect_failed`
   * when the vendor delivered and storing it kept failing (paid, ours), and
   * `stalled` when workers kept dying before the vendor ever said done.
   */
  private static async giveUpCollect(
    job: RenderJobDoc,
    step: RenderStepDoc,
    detail: string
  ): Promise<void> {
    const code =
      step.type === renderStepTypeSchema.enum.ffmpeg
        ? failureCodeSchema.enum.ffmpeg_error
        : step.deliveredAt
          ? failureCodeSchema.enum.collect_failed
          : failureCodeSchema.enum.stalled;
    await Manager.failStep(job, step, code, detail);
  }

  /**
   * Downloads the sheet, splits it into panels, and makes them the
   * character's current sheet. A character deleted while its sheet rendered
   * has nowhere to put it: the step completes with no artifact, and any
   * files an earlier attempt wrote for this generation are deleted, which
   * is what deleting asked for.
   */
  private static async storeSheet(
    job: SheetJobDoc,
    step: RenderStepDoc,
    result: ImageResult,
    scratch: string
  ): Promise<void> {
    const keys = sheetStorageKeys(job.characterId.toString(), job.newGeneration);
    const character = await CharacterRepo.findForJob(job.characterId, job.userId);
    if (!character) {
      await Manager.deleteSheetFiles(keys);
      await Manager.completeStep(job, step, {
        artifactKey: null,
        billableUnits: result.billableUnits,
      });
      return;
    }
    const storage = getStorage();
    const sheetPath = join(scratch, "sheet.png");
    await downloadToFile(result.url, sheetPath);
    const panelPaths = await onFile(UNREADABLE_OUTPUT, () => splitSheet(sheetPath, scratch));
    const panelUploads = keys.panels.map((key, i) => {
      const panelPath = panelPaths[i];
      if (!panelPath) throw new Error(`Panel ${i} is missing`);
      return storage.putFile(key, panelPath, "image/png");
    });
    await Promise.all([storage.putFile(keys.sheet, sheetPath, "image/png"), ...panelUploads]);
    await CharacterRepo.setSheet(character._id, keys.panels, job.newGeneration);
    await Manager.completeStep(job, step, {
      artifactKey: keys.sheet,
      billableUnits: result.billableUnits,
    });
  }

  /**
   * Downloads the edited clip and checks its length against the template's
   * before storing it. A wrong length is the vendor's fault and fails the
   * job at once (`duration_mismatch`); it is not retried, because the same
   * file would come back. The master is recorded on the step only: the
   * project points at it once the overlay step has made its export, so a
   * render that fails there leaves the project on its last good video.
   */
  private static async storeMaster(
    job: VideoJobDoc,
    step: RenderStepDoc,
    result: VideoResult,
    scratch: string
  ): Promise<void> {
    const project = await Manager.projectOf(job);
    const masterPath = join(scratch, "master.mp4");
    await downloadToFile(result.url, masterPath);
    const observed = await onFile(UNREADABLE_OUTPUT, () => probeDuration(masterPath));
    const expected = project.pipelineSnapshot.durationSeconds;
    if (Math.abs(observed - expected) > DURATION_TOLERANCE_SECONDS) {
      const detail = `Vendor returned ${observed.toFixed(2)}s for a ${expected}s template`;
      await Manager.failStep(job, step, failureCodeSchema.enum.duration_mismatch, detail);
      return;
    }
    const masterKey = `projects/${project._id}/${job._id}/master.mp4`;
    await getStorage().putFile(masterKey, masterPath, "video/mp4");
    await Manager.completeStep(job, step, {
      artifactKey: masterKey,
      actualPrompt: result.actualPrompt,
      billableUnits: result.billableUnits,
    });
  }

  /**
   * Draws the text over this job's master and makes the result the
   * project's video: master, export and poster are pointed at in one write,
   * so the project never names a master whose export wasn't made. The files
   * go under the job's own folder, as the master does: a stale worker of
   * another job, whose `setOutputs` is refused, can't overwrite the video
   * the project points at. The files this one replaced are deleted at once:
   * a share page still playing them fails until reloaded, and a reload
   * shows the new video.
   */
  private static async collectFfmpeg(
    job: VideoJobDoc,
    step: RenderStepDoc,
    scratch: string
  ): Promise<void> {
    const project = await Manager.projectOf(job);
    const masterKey = await Manager.masterOf(job, step);

    const storage = getStorage();
    const masterPath = join(scratch, "master.mp4");
    const exportPath = join(scratch, "export.mp4");
    const posterPath = join(scratch, "poster.jpg");
    await storage.getToFile(masterKey, masterPath);

    const defaults = project.pipelineSnapshot.steps[step.stepIndex]?.overlayDefaults ?? null;
    const answers = madeWith(project);
    const style = answers.overlayConfig ?? styleFromDefaults(defaults);
    const overlay =
      defaults && style ? overlaySpec(defaults.lineFields, answers.fieldValues, style) : null;
    const durationSeconds = project.pipelineSnapshot.durationSeconds;
    await onFile(OVERLAY_FAILED, () =>
      renderExport({ masterPath, outPath: exportPath, overlay, durationSeconds })
    );
    const posterAt = Math.min(durationSeconds - 0.5, (overlay?.showAt ?? 0) + 1);
    await onFile(OVERLAY_FAILED, () => posterFrame(exportPath, posterPath, posterAt));

    const exportKey = `projects/${project._id}/${job._id}/export.mp4`;
    const posterKey = `projects/${project._id}/${job._id}/poster.jpg`;
    await Promise.all([
      storage.putFile(exportKey, exportPath, "video/mp4"),
      storage.putFile(posterKey, posterPath, "image/jpeg"),
    ]);
    const previous = await ProjectRepo.setOutputs(
      project._id,
      job._id,
      { masterKey, exportKey, posterKey },
      { fieldValues: answers.fieldValues, overlayConfig: style }
    );
    if (previous) {
      await Manager.deleteReplaced(previous, [masterKey, exportKey, posterKey]);
    } else {
      console.error(`Job ${job._id} no longer holds project ${project._id}; outputs not saved`);
    }
    await Manager.completeStep(job, step, { artifactKey: exportKey });
  }

  /**
   * The files new outputs replaced. A redraw keeps the master it drew on,
   * and a re-collect of the same job replaced its own keys: both are kept.
   * A paid re-render's old master goes too, since it holds the user's face
   * and the project no longer points at it (its job's step record still
   * names the key). Only keys in the project's own folder: a
   * master that is the template's shared footage is never deleted. Logged,
   * not thrown: the new video is already saved, and a leftover file goes
   * with the project's folder.
   */
  private static async deleteReplaced(previous: ProjectDoc, kept: string[]): Promise<void> {
    const folder = `projects/${previous._id}/`;
    const replaced = [previous.masterKey, previous.exportKey, previous.posterKey].filter(
      (key): key is string => !!key && key.startsWith(folder) && !kept.includes(key)
    );
    try {
      await Promise.all(replaced.map((key) => getStorage().delete(key)));
    } catch (err) {
      console.error(`Project ${previous._id}: replaced files not deleted: ${messageOf(err)}`);
    }
  }

  /**
   * The master an overlay step draws on. A paid render's is the output of
   * its last edit step before this one. A re-export has no edit step: its
   * FFmpeg step comes first, and its master is the job's source, which was
   * the project's master when the redraw was claimed.
   */
  private static async masterOf(job: VideoJobDoc, step: RenderStepDoc): Promise<string> {
    const steps = await StepRepo.listByJob(job._id);
    if (steps[0]?._id.equals(step._id)) return job.sourceVideoKey;
    const edit = steps.findLast(
      (s) => s.stepIndex < step.stepIndex && s.type === renderStepTypeSchema.enum.edit
    );
    if (!edit?.artifactKey) throw new PermanentError("No master to overlay");
    return edit.artifactKey;
  }

  private static async completeJob(job: RenderJobDoc, steps: RenderStepDoc[]): Promise<void> {
    const completed = await Repo.markCompleted(job._id, {
      billableUnits: sumOrNull(steps.map((s) => s.billableUnits)),
      estimatedCostUsd: sumOrNull(steps.map((s) => s.estimatedCostUsd)),
    });
    if (completed && job.kind === renderJobKindSchema.enum.render) {
      await ProjectRepo.setStatus(job.projectId, projectStatusSchema.enum.complete);
    }
  }

  private static projectOf(job: VideoJobDoc): Promise<ProjectDoc> {
    return ProjectRepo.findForJob(job.projectId);
  }

  /**
   * One sheet generation's files, by the job that failed making it and by
   * the retention sweep. Safe to repeat: deleting a key that isn't there is
   * not an error.
   */
  static async deleteSheetFiles(keys: SheetKeys): Promise<void> {
    const storage = getStorage();
    await Promise.all([keys.sheet, ...keys.panels].map((key) => storage.delete(key)));
  }

  /**
   * Every file a project's renders made. They all live under the project's
   * own folder (master, export and poster, per job), so a file type
   * added later is deleted too. Safe to repeat, like `deleteSheetFiles`.
   */
  static async deleteProjectFiles(projectId: Types.ObjectId): Promise<void> {
    await getStorage().deletePrefix(`projects/${projectId}/`);
  }

  /** The browser's view of a job; `failureDetail` is left out, since it is the vendor's raw text. */
  static toStatusResponse(job: RenderJobDoc): RenderJobStatusResponse {
    return {
      jobId: toIdString(job._id),
      kind: job.kind,
      status: job.status,
      failureCode: job.failureCode ?? null,
      startedAt: job.startedAt?.toISOString() ?? null,
      finishedAt: job.finishedAt?.toISOString() ?? null,
      createdAt: job.createdAt.toISOString(),
    };
  }
}

/**
 * Runs ffmpeg or ffprobe on a file. The process exiting with an error, or a
 * probe that can't read what it printed, means the file is bad and would
 * fail the same way again: `PermanentError`, prefixed with `what`. A process
 * that never started or was stopped is ours (`isLocalProcessFailure`), and
 * is thrown as is so collect retries it.
 */
async function onFile<T>(what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isLocalProcessFailure(err)) throw err;
    throw new PermanentError(`${what}: ${messageOf(err)}`);
  }
}

async function vendorSubmit<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    throw new VendorSubmitError(messageOf(err), { cause: err });
  }
}

/**
 * The reconciler's loop over one kind of stuck record. A record whose repair
 * throws is logged and tried again on the next sweep.
 */
async function forEachLogged<T extends { _id: Types.ObjectId }>(
  records: T[],
  repair: (record: T) => Promise<void>
): Promise<void> {
  for (const record of records) {
    try {
      await repair(record);
    } catch (err) {
      console.error(`[reconcile] ${record._id}: ${messageOf(err)}`);
    }
  }
}

/**
 * A delivered step whose store failed waits out a backoff before the next
 * try. An undelivered one whose failures were only dead workers doesn't:
 * nothing it holds is at risk, and waiting only delays the user.
 */
function isBackingOff(step: RenderStepDoc): boolean {
  return step.deliveredAt != null && step.collectFailures > 0;
}

function isActive(job: RenderJobDoc): boolean {
  return activeStatusSchema.safeParse(job.status).success;
}

/**
 * What the job draws: the project's `pending` change where it has one,
 * and what is stored for the rest. Re-run after `setOutputs` moved the
 * change in, it reads the same answers from the project itself.
 */
function madeWith(project: ProjectDoc): MadeWith {
  return {
    fieldValues: project.pending?.fieldValues ?? project.fieldValues,
    overlayConfig: project.pending?.overlayConfig ?? project.overlayConfig ?? null,
  };
}

/** First render of a project: no style chosen yet, so the template's is used and then saved. */
function styleFromDefaults(defaults: OverlayDefaults | null): OverlayConfig | null {
  return defaults ? toOverlayConfig(defaults) : null;
}

/**
 * Only the style fields, from anything that carries them: a template's
 * defaults (which also name `lineFields`) or a stored subdocument.
 */
export function toOverlayConfig(style: OverlayConfig): OverlayConfig {
  return { font: style.font, color: style.color, position: style.position, showAt: style.showAt };
}

/**
 * The words on the two lines, from `fieldValues` by the keys the template
 * names. The video and the share page both read them here, so they match.
 */
export function overlayLines(
  lineFields: string[],
  fieldValues: Map<string, string>
): { line1: string; line2: string } {
  const lineText = (i: number) => {
    const key = lineFields[i];
    return key === undefined ? "" : (fieldValues.get(key) ?? "");
  };
  return { line1: lineText(0), line2: lineText(1) };
}

export function overlaySpec(
  lineFields: string[],
  fieldValues: Map<string, string>,
  style: OverlayConfig
): OverlaySpec {
  return { ...overlayLines(lineFields, fieldValues), ...toOverlayConfig(style) };
}

/**
 * The adapter this job was submitted on. After a vendor switch, a job still
 * in flight is failed with a clear reason rather than asked about on a
 * vendor that never saw it.
 */
function providerFor(job: RenderJobDoc): VideoProvider {
  const provider = getProvider();
  if (provider.name !== job.provider) {
    throw new PermanentError(
      `Submitted on ${job.provider}, but the current provider is ${provider.name}`
    );
  }
  return provider;
}

/**
 * Where a submitted step is asked about. Only `markSubmitted` moves a vendor
 * step to `submitted`, and it sets both fields, so a step missing either was
 * never submitted.
 */
function jobRefOf(step: RenderStepDoc): JobRef {
  if (step.vendorRequestId == null || step.model == null) {
    throw new PermanentError(`Step ${step._id} was never submitted`);
  }
  return { providerJobId: step.vendorRequestId, model: step.model };
}

function sumOrNull(values: Array<number | null | undefined>): number | null {
  return values.reduce<number | null>((sum, v) => (v == null ? sum : (sum ?? 0) + v), null);
}
