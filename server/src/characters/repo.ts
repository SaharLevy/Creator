import { characterStatusSchema, errorCodeSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { NotFoundError } from "../utils/customErrors.js";
import { uniqueIds } from "../utils/ids.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Character } from "./model.js";
import type { CharacterDoc, CharacterStatus, NewCharacter, SheetClaimUpdate } from "./types.js";

export class Repo {
  /** Scoped to the owner; "not yours" and "doesn't exist" are the same answer. */
  static findById(id: Types.ObjectId, userId: Types.ObjectId): Promise<CharacterDoc> {
    return Character.findOne({ _id: id, userId, deletedAt: null })
      .orFail(() => new NotFoundError(errorCodeSchema.enum.character_not_found))
      .exec();
  }

  /**
   * Worker-side, by the ids a sheet job carries. `null` is normal: the user
   * can delete the character while its sheet is still rendering.
   */
  static findForJob(id: Types.ObjectId, userId: Types.ObjectId): Promise<CharacterDoc | null> {
    return Character.findOne({ _id: id, userId, deletedAt: null }).exec();
  }

  /** All of them or an error. Duplicates are dropped before counting. */
  static async findManyOwned(
    ids: Types.ObjectId[],
    userId: Types.ObjectId
  ): Promise<CharacterDoc[]> {
    const unique = uniqueIds(ids);
    const characters = await Character.find({
      _id: { $in: unique },
      userId,
      deletedAt: null,
    }).exec();
    if (characters.length !== unique.length) {
      throw new NotFoundError(errorCodeSchema.enum.character_not_found);
    }
    return characters;
  }

  static listByUser(
    userId: Types.ObjectId,
    { page, limit }: PaginationQuery
  ): Promise<CharacterDoc[]> {
    return Character.find({ userId, deletedAt: null })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec();
  }

  /** Soft-deleted characters don't count: their photos may be deleted. */
  static async usesAsset(assetId: Types.ObjectId, userId: Types.ObjectId): Promise<boolean> {
    return (await Character.exists({ userId, assetIds: assetId, deletedAt: null })) !== null;
  }

  static create(newCharacter: NewCharacter): Promise<CharacterDoc> {
    return Character.create(newCharacter);
  }

  static rename(id: Types.ObjectId, userId: Types.ObjectId, label: string): Promise<CharacterDoc> {
    return Character.findOneAndUpdate(
      { _id: id, userId, deletedAt: null },
      { label },
      { returnDocument: "after" }
    )
      .orFail(() => new NotFoundError(errorCodeSchema.enum.character_not_found))
      .exec();
  }

  static setStatus(id: Types.ObjectId, status: CharacterStatus): Promise<CharacterDoc | null> {
    return Character.findByIdAndUpdate(id, { status }, { returnDocument: "after" }).exec();
  }

  /**
   * Moves the character to `pending` only if it isn't already, in one
   * write, so two regenerate requests can't both start a sheet. Only while
   * the photos are still `seenAssetIds`, the ones the caller read and is
   * about to send: a regenerate with new photos may have replaced them in
   * between. New photos and their consent go in the same write, so a losing
   * request changes nothing, and only onto a character that still has no
   * sheet, in case one landed after the manager's check. `null` means the
   * claim lost.
   */
  static claimForSheet(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    seenAssetIds: Types.ObjectId[],
    update?: SheetClaimUpdate
  ): Promise<CharacterDoc | null> {
    return Character.findOneAndUpdate(
      {
        _id: id,
        userId,
        deletedAt: null,
        status: { $ne: characterStatusSchema.enum.pending },
        assetIds: seenAssetIds,
        ...(update && { sheetKeys: { $size: 0 } }),
      },
      { ...update, status: characterStatusSchema.enum.pending },
      { returnDocument: "after" }
    ).exec();
  }

  /**
   * Sets values rather than incrementing, so collecting the same sheet twice
   * lands on the same generation.
   */
  static setSheet(
    id: Types.ObjectId,
    sheetKeys: string[],
    generation: number
  ): Promise<CharacterDoc | null> {
    return Character.findByIdAndUpdate(
      id,
      { sheetKeys, generation, status: characterStatusSchema.enum.ready },
      { returnDocument: "after" }
    ).exec();
  }

  /** A second delete finds nothing, so the first `deletedAt` is never overwritten. */
  static deleteCharacter(id: Types.ObjectId, userId: Types.ObjectId): Promise<CharacterDoc> {
    return Character.findOneAndUpdate(
      { _id: id, userId, deletedAt: null },
      { deletedAt: new Date() },
      { returnDocument: "after" }
    )
      .orFail(() => new NotFoundError(errorCodeSchema.enum.character_not_found))
      .exec();
  }

  /**
   * Only if it is still `pending`: a sheet that landed between the sweep's
   * check and this write keeps its `ready`.
   */
  static failOrphan(id: Types.ObjectId): Promise<CharacterDoc | null> {
    return Character.findOneAndUpdate(
      { _id: id, status: characterStatusSchema.enum.pending },
      { status: characterStatusSchema.enum.failed },
      { returnDocument: "after" }
    ).exec();
  }

  /** Pending characters the orphan sweep checks for a live sheet job. */
  static listPendingBefore(before: Date): Promise<CharacterDoc[]> {
    return Character.find({
      status: characterStatusSchema.enum.pending,
      deletedAt: null,
      updatedAt: { $lte: before },
    }).exec();
  }

  static listDeletedBefore(before: Date): Promise<CharacterDoc[]> {
    return Character.find({ deletedAt: { $ne: null, $lte: before } }).exec();
  }

  /** Permanent. Only the retention sweep calls this, after the sheets are gone from storage. */
  static purge(id: Types.ObjectId): Promise<unknown> {
    return Character.deleteOne({ _id: id, deletedAt: { $ne: null } }).exec();
  }
}
