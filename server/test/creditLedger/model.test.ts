import { Types } from "mongoose";
import { LedgerEntry } from "../../src/creditLedger/model.js";
import { useMongo } from "../setup/mongo.js";

useMongo();

beforeEach(async () => {
  await LedgerEntry.syncIndexes();
});

describe("stripePaymentId index", () => {
  it("lets any number of rows without a Stripe id coexist", async () => {
    const userId = new Types.ObjectId();
    await LedgerEntry.create({ userId, delta: -10, reason: "render", jobId: new Types.ObjectId() });
    await LedgerEntry.create({ userId, delta: 10, reason: "refund", jobId: new Types.ObjectId() });
    await LedgerEntry.create({ userId, delta: 5, reason: "grant" });
    expect(await LedgerEntry.countDocuments({ userId })).toBe(3);
  });

  it("refuses the same Stripe payment twice", async () => {
    const userId = new Types.ObjectId();
    await LedgerEntry.create({ userId, delta: 100, reason: "purchase", stripePaymentId: "pi_1" });
    await expect(
      LedgerEntry.create({ userId, delta: 100, reason: "purchase", stripePaymentId: "pi_1" })
    ).rejects.toMatchObject({ code: 11000 });
  });
});
