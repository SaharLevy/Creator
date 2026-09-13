import mongoose from "mongoose";
import { useMongo } from "./mongo.js";

/**
 * Proves the in-memory Mongo helper itself: rows written in one test are
 * gone by the next. Every repo test relies on that.
 */
useMongo();

const Probe = mongoose.model("Probe", new mongoose.Schema({ n: Number }));

describe("useMongo", () => {
  it("writes and reads through mongoose", async () => {
    await Probe.create({ n: 1 });
    expect(await Probe.countDocuments()).toBe(1);
  });

  it("starts the next test with empty collections", async () => {
    expect(await Probe.countDocuments()).toBe(0);
  });
});
