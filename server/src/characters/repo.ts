import type { Types } from "mongoose";
import { Character } from "./model.js";
import type { CharacterData, CharacterDoc, CharacterStatus } from "./types.js";

export class Repo {
  static findById(id: string | Types.ObjectId): Promise<CharacterDoc | null> {
    return Character.findOne({ _id: id, deletedAt: null }).exec();
  }

  static findManyByIds(ids: Array<string | Types.ObjectId>): Promise<CharacterDoc[]> {
    return Character.find({ _id: { $in: ids }, deletedAt: null }).exec();
  }

  static listByUser(userId: string | Types.ObjectId): Promise<CharacterDoc[]> {
    return Character.find({ userId, deletedAt: null }).sort({ createdAt: -1 }).exec();
  }

  static create(
    data: Omit<CharacterData, "createdAt" | "updatedAt" | "deletedAt">
  ): Promise<CharacterDoc> {
    return Character.create(data);
  }

  static setStatus(
    id: string | Types.ObjectId,
    status: CharacterStatus
  ): Promise<CharacterDoc | null> {
    return Character.findByIdAndUpdate(id, { status }, { returnDocument: "after" }).exec();
  }

  /** A new sheet is a new generation. The old keys stay in storage; nothing is overwritten. */
  static setSheet(
    id: string | Types.ObjectId,
    sheetKeys: string[],
    generation: number
  ): Promise<CharacterDoc | null> {
    return Character.findByIdAndUpdate(
      id,
      { sheetKeys, generation, status: "ready" },
      { returnDocument: "after" }
    ).exec();
  }

  static softDelete(id: string | Types.ObjectId): Promise<CharacterDoc | null> {
    return Character.findByIdAndUpdate(
      id,
      { deletedAt: new Date() },
      { returnDocument: "after" }
    ).exec();
  }
}
