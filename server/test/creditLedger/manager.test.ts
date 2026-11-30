import { Types } from "mongoose";
import { Manager } from "../../src/creditLedger/manager.js";
import { LedgerEntry } from "../../src/creditLedger/model.js";
import { Manager as RenderJobManager } from "../../src/renderJobs/manager.js";
import { Repo as RenderJobRepo } from "../../src/renderJobs/repo.js";
import { User } from "../../src/users/model.js";
import { FakeProvider } from "../../src/video/fake.js";
import { fund } from "../setup/credits.js";
import { useMongo } from "../setup/mongo.js";

/**
 * Where credits can be lost or paid twice: a charge race, a refund that
 * runs more than once, and the sweep that refunds what a crash dropped.
 */
useMongo();

const MINUTE = 60 * 1000;
const userId = new Types.ObjectId();

async function balance(): Promise<number> {
  return (await User.findById(userId).orFail().exec()).creditBalance;
}

/** A paid render job as `createVideoJob` writes it, without steps or a queue. */
async function paidJob(credits = 10) {
  const charge = await Manager.charge(userId, credits, "render");
  const job = await RenderJobRepo.createVideoJob({
    _id: charge.jobId,
    creditsHeld: charge.credits,
    userId,
    provider: new FakeProvider().name,
    projectId: new Types.ObjectId(),
    sourceVideoKey: "templates/santa/source.mp4",
    characters: [{ characterId: new Types.ObjectId(), sheetKeys: ["k0"] }],
  });
  return { charge, job };
}

it("lets only one of two charges spend the last credits", async () => {
  await fund(userId, 10);
  const results = await Promise.allSettled([
    Manager.charge(userId, 10, "render"),
    Manager.charge(userId, 10, "render"),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find((r) => r.status === "rejected")).toMatchObject({
    reason: { code: "insufficient_credits", statusCode: 402 },
  });
  expect(await balance()).toBe(0);
  expect(await LedgerEntry.countDocuments({ userId })).toBe(1);
});

it("refunds a failed job once, however many times it is failed and settled", async () => {
  await fund(userId, 100);
  const { job } = await paidJob();
  await Promise.all([
    RenderJobManager.failJob(job, "vendor_failed", "boom"),
    RenderJobManager.failJob(job, "vendor_failed", "boom"),
  ]);
  await Manager.settle(new Date(Date.now() + 10 * MINUTE));
  expect(await balance()).toBe(100);
  expect(await LedgerEntry.countDocuments({ jobId: job._id, reason: "refund" })).toBe(1);
});

describe("settle", () => {
  it("refunds a charge whose job was never written, once it is old enough", async () => {
    await fund(userId, 100);
    await Manager.charge(userId, 10, "render");
    expect(await Manager.settle(new Date(Date.now() + MINUTE))).toBe(0);
    expect(await Manager.settle(new Date(Date.now() + 10 * MINUTE))).toBe(1);
    expect(await balance()).toBe(100);
  });

  it("refunds a lost refund even when the job failed days after its charge", async () => {
    await fund(userId, 100);
    const lost = await paidJob();
    await paidJob();
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * MINUTE);
    await LedgerEntry.collection.updateMany({}, { $set: { createdAt: twoDaysAgo } });
    await RenderJobRepo.markFailed(lost.job._id, "failed", "vendor_failed", "boom");
    expect(await Manager.settle(new Date(Date.now() + 10 * MINUTE))).toBe(1);
    expect(await balance()).toBe(90);
  });
});

describe("purchase", () => {
  it("credits a Stripe payment once, however many times it is delivered", async () => {
    await LedgerEntry.init();
    await fund(userId, 0);
    expect(await Manager.purchase(userId, 40, "cs_test_1")).toBe(true);
    expect(await Manager.purchase(userId, 40, "cs_test_1")).toBe(false);
    expect(await balance()).toBe(40);
    const rows = await LedgerEntry.find({ userId }).exec();
    expect(rows).toMatchObject([{ delta: 40, reason: "purchase", stripePaymentId: "cs_test_1" }]);
  });
});
