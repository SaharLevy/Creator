import { errorCodeSchema } from "@creator/shared";
import type { ClientSession, Types } from "mongoose";
import { UnauthorizedError } from "../utils/customErrors.js";
import { User } from "./model.js";
import type { NewUser, UserDoc } from "./types.js";

export class Repo {
  /**
   * The only caller holds an id from a session cookie, so a miss means the
   * account is gone and the session is dead: `unauthorized`, not a 404.
   */
  static findById(id: Types.ObjectId): Promise<UserDoc> {
    return User.findById(id)
      .orFail(() => new UnauthorizedError(errorCodeSchema.enum.unauthorized))
      .exec();
  }

  /** `null` on a miss: an unknown email at login is normal, and must fail like a wrong password. */
  static findByEmail(email: string): Promise<UserDoc | null> {
    return User.findOne({ email }).exec();
  }

  static create(newUser: NewUser): Promise<UserDoc> {
    return User.create(newUser);
  }

  /**
   * The check and the write in one operation, so two requests that both
   * read a balance of 20 can't both spend it. `null` means too few credits.
   */
  static deductCredits(
    id: Types.ObjectId,
    credits: number,
    session: ClientSession
  ): Promise<UserDoc | null> {
    return User.findOneAndUpdate(
      { _id: id, creditBalance: { $gte: credits } },
      { $inc: { creditBalance: -credits } },
      { returnDocument: "after", session }
    ).exec();
  }

  static async addCredits(
    id: Types.ObjectId,
    credits: number,
    session: ClientSession
  ): Promise<void> {
    await User.updateOne({ _id: id }, { $inc: { creditBalance: credits } }, { session }).exec();
  }
}
