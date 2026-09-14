import type { Types } from "mongoose";
import { Asset } from "./model.js";
import type { AssetData, AssetDoc } from "./types.js";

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
}
