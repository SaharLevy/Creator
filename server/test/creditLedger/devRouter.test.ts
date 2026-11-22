import { ledgerReasonSchema } from "@creator/shared";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { LedgerEntry } from "../../src/creditLedger/model.js";
import { User } from "../../src/users/model.js";
import { SESSION_COOKIE, signSession } from "../../src/utils/auth.js";
import { useMongo } from "../setup/mongo.js";

/** The dev grant adds credits the ledger can explain, and exists only behind its flag. */
process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";
process.env.ENABLE_DEV_CREDITS = "true";

useMongo();

async function signedIn() {
  const user = await User.create({ email: "a@test.invalid", passwordHash: "unused" });
  return { user, cookie: `${SESSION_COOKIE}=${await signSession(user._id)}` };
}

it("adds 100 credits with a matching grant row", async () => {
  const { user, cookie } = await signedIn();
  await request(createApp()).post("/api/credits/dev-grant").set("Cookie", cookie).expect(204);
  expect((await User.findById(user._id).orFail().exec()).creditBalance).toBe(100);
  const rows = await LedgerEntry.find({ userId: user._id }).exec();
  expect(rows).toMatchObject([{ delta: 100, reason: ledgerReasonSchema.enum.grant }]);
});

it("refuses a session whose user is gone, leaving no ledger row", async () => {
  const { user, cookie } = await signedIn();
  await User.deleteOne({ _id: user._id }).exec();
  await request(createApp()).post("/api/credits/dev-grant").set("Cookie", cookie).expect(401);
  expect(await LedgerEntry.countDocuments({ userId: user._id })).toBe(0);
});

it("is not mounted without ENABLE_DEV_CREDITS", async () => {
  const { cookie } = await signedIn();
  delete process.env.ENABLE_DEV_CREDITS;
  const app = createApp();
  process.env.ENABLE_DEV_CREDITS = "true";
  await request(app).post("/api/credits/dev-grant").set("Cookie", cookie).expect(404);
});
