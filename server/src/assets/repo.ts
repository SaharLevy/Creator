import type { Types } from "mongoose";
import { Asset } from "./model.js";
import type { AssetData, AssetDoc, ModerationStatus } from "./types.js";

export class Repo {
  static findById(id: string | Types.ObjectId): Promise<AssetDoc | null> {
    return Asset.findById(id).exec();
  }

  static findManyByIds(ids: Array<string | Types.ObjectId>): Promise<AssetDoc[]> {
    return Asset.find({ _id: { $in: ids } }).exec();
  }

  static findManyOwned(
    ids: Array<string | Types.ObjectId>,
    userId: string | Types.ObjectId
  ): Promise<AssetDoc[]> {
    return Asset.find({ _id: { $in: ids }, userId }).exec();
  }

  static create(data: Omit<AssetData, "createdAt" | "updatedAt">): Promise<AssetDoc> {
    return Asset.create(data);
  }

  static setModeration(
    id: string | Types.ObjectId,
    moderation: ModerationStatus
  ): Promise<AssetDoc | null> {
    return Asset.findByIdAndUpdate(id, { moderation }, { returnDocument: "after" }).exec();
  }

  static async delete(id: string | Types.ObjectId): Promise<void> {
    await Asset.deleteOne({ _id: id }).exec();
  }
}
