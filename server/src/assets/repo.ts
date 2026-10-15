import { errorCodeSchema, type ModerationStatus } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import { uniqueIds } from "../utils/ids.js";
import { Asset } from "./model.js";
import type { AssetDoc, NewAsset } from "./types.js";

export class Repo {
  static findById(id: Types.ObjectId, userId: Types.ObjectId): Promise<AssetDoc> {
    return Asset.findOne({ _id: id, userId })
      .orFail(() => new NotFoundError(errorCodeSchema.enum.asset_not_found))
      .exec();
  }

  /**
   * All of them or an error, never a partial list. Duplicates are dropped
   * first, so a repeated id is not mistaken for a missing one. A photo that
   * isn't the user's is reported the same as one that doesn't exist.
   */
  static async findManyOwned(ids: Types.ObjectId[], userId: Types.ObjectId): Promise<AssetDoc[]> {
    const unique = uniqueIds(ids);
    const assets = await Asset.find({ _id: { $in: unique }, userId }).exec();
    if (assets.length !== unique.length) {
      throw new NotFoundError(errorCodeSchema.enum.asset_not_found);
    }
    return assets;
  }

  static create(newAsset: NewAsset): Promise<AssetDoc> {
    return Asset.create(newAsset);
  }

  /** The moderation step's verdict. Nothing downstream uses a photo until it is `ok`. */
  static setModeration(id: Types.ObjectId, moderation: ModerationStatus): Promise<AssetDoc | null> {
    return Asset.findByIdAndUpdate(id, { moderation }, { returnDocument: "after" }).exec();
  }
}
