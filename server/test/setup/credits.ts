import type { Types } from "mongoose";
import { User } from "../../src/users/model.js";

/**
 * Gives `userId` a user row with enough credits that charging never gets in
 * the way. Most job tests make work for a bare ObjectId with no user behind
 * it; every paid job now needs one to charge.
 */
export async function fund(userId: Types.ObjectId, credits = 1000): Promise<void> {
  await User.updateOne(
    { _id: userId },
    {
      $set: { creditBalance: credits },
      $setOnInsert: { email: `${userId}@test.invalid`, passwordHash: "unused" },
    },
    { upsert: true }
  ).exec();
}
