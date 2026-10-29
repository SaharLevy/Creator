import { errorCodeSchema } from "@creator/shared";
import type { Types } from "mongoose";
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
}
