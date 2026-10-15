import { Types } from "mongoose";
import { RenderStep, renderStepTypeSchema } from "../../src/renderSteps/model.js";
import { Repo } from "../../src/renderSteps/repo.js";
import type { RenderStepDoc } from "../../src/renderSteps/types.js";
import { useMongo } from "../setup/mongo.js";

/**
 * The collect fence: a worker whose claim the reconciler released, and a
 * second worker re-claimed, must find nothing to write.
 */
useMongo();

const MINUTE = 60 * 1000;

/**
 * A submitted step claimed for collect 11 minutes ago, released by the
 * reconciler as abandoned, and claimed again by a second worker. `stale` is
 * the step as the first worker holds it; `live` is the second worker's claim.
 */
async function reclaimedStep(): Promise<{ stale: RenderStepDoc; live: RenderStepDoc }> {
  const [step] = await Repo.createMany([
    { jobId: new Types.ObjectId(), stepIndex: 0, type: renderStepTypeSchema.enum.sheet },
  ]);
  if (!step) throw new Error("no step");
  await Repo.claimForSubmit(step._id);
  await Repo.markSubmitted(step._id, {
    model: "fake/sheet",
    vendorRequestId: "req-1",
    prompt: null,
    estimatedCostUsd: null,
  });
  await Repo.claimForCollect(step._id);
  await RenderStep.updateOne({ _id: step._id }, { claimedAt: new Date(Date.now() - 11 * MINUTE) });
  const stale = await Repo.findById(step._id);
  if (!(await Repo.releaseAfterFailure(stale))) throw new Error("not released");
  const live = await Repo.claimForCollect(step._id);
  if (!live) throw new Error("not re-claimed");
  return { stale, live };
}

/** The second worker's claim, exactly as it took it. */
async function expectHeldBy(live: RenderStepDoc): Promise<void> {
  const after = await Repo.findById(live._id);
  expect(after.status).toBe("collecting");
  expect(after.claimedAt).toEqual(live.claimedAt);
  expect(after.collectFailures).toBe(1);
  expect(after.deliveredAt).toBeNull();
  expect(after.error).toBeNull();
  expect(after.finishedAt).toBeNull();
}

describe("a stale collect claim", () => {
  it("can't complete a step another worker re-claimed", async () => {
    const { stale, live } = await reclaimedStep();
    expect(await Repo.markCompleted(stale, { artifactKey: "k" })).toBeNull();
    await expectHeldBy(live);
  });

  it("can't fail a step another worker re-claimed", async () => {
    const { stale, live } = await reclaimedStep();
    expect(await Repo.markFailed(stale, "storing failed")).toBeNull();
    await expectHeldBy(live);
  });

  it("can't release and count a failure on a step another worker re-claimed", async () => {
    const { stale, live } = await reclaimedStep();
    expect(await Repo.releaseAfterFailure(stale)).toBeNull();
    await expectHeldBy(live);
  });

  it("can't release a step another worker re-claimed", async () => {
    const { stale, live } = await reclaimedStep();
    expect(await Repo.releaseCollect(stale)).toBeNull();
    await expectHeldBy(live);
  });

  it("can't mark delivered a step another worker re-claimed", async () => {
    const { stale, live } = await reclaimedStep();
    expect(await Repo.markDelivered(stale)).toBeNull();
    await expectHeldBy(live);
  });

  it("leaves the live claim free to complete the step", async () => {
    const { live } = await reclaimedStep();
    const completed = await Repo.markCompleted(live, { artifactKey: "k" });
    expect(completed?.status).toBe("completed");
    expect(completed?.artifactKey).toBe("k");
  });
});
