import type { Types } from "mongoose";
import { User } from "./model.js";
import type { UserData, UserDoc } from "./types.js";

export class Repo {
  static findById(id: string | Types.ObjectId): Promise<UserDoc | null> {
    return User.findById(id).exec();
  }

  static findByEmail(email: string): Promise<UserDoc | null> {
    return User.findOne({ email: email.toLowerCase().trim() }).exec();
  }

  static create(
    data: Omit<UserData, "createdAt" | "updatedAt" | "creditBalance" | "emailVerifiedAt">
  ): Promise<UserDoc> {
    return User.create(data);
  }
}
