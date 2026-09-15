import { Types } from "mongoose";
import { Repo as AssetRepo } from "../assets/repo.js";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import type { RenderJobDoc } from "../renderJobs/types.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/customErrors.js";
import { Repo } from "./repo.js";
import type { CharacterDoc, CharacterResponse } from "./types.js";

export const MIN_USABLE_PHOTOS = 3;

export interface CreateCharacterInput {
  label: string;
  assetIds: string[];
  consentWording: string;
}

export class Manager {
  static async getOwned(id: string, userId: string | Types.ObjectId): Promise<CharacterDoc> {
    const character = await Repo.findById(id);
    if (character === null || !character.userId.equals(userId)) {
      throw new NotFoundError("Character not found", "character_not_found");
    }
    return character;
  }

  static listForUser(userId: string | Types.ObjectId): Promise<CharacterDoc[]> {
    return Repo.listByUser(userId);
  }

  /**
   * Three *usable* photos, counted after checks rather than at upload. Until
   * the Rekognition step exists every photo with `moderation: ok` counts;
   * the sheet job is queued straight away, so a character is `pending` from
   * its first second and `ready` about forty seconds later.
   */
  static async create(
    userId: string | Types.ObjectId,
    input: CreateCharacterInput
  ): Promise<{ character: CharacterDoc; job: RenderJobDoc }> {
    const assets = await AssetRepo.findManyOwned(input.assetIds, userId);
    if (assets.length !== input.assetIds.length) {
      throw new NotFoundError("Photo not found", "asset_not_found");
    }
    const usable = assets.filter((a) => a.moderation === "ok" && a.qualityChecks?.passed !== false);
    if (usable.length < MIN_USABLE_PHOTOS) {
      throw new BadRequestError(
        `At least ${MIN_USABLE_PHOTOS} usable photos are needed; ${usable.length} passed checks`,
        "not_enough_photos"
      );
    }

    const character = await Repo.create({
      userId: new Types.ObjectId(userId),
      label: input.label,
      assetIds: usable.map((a) => a._id),
      photoCount: usable.length,
      sheetKeys: [],
      status: "pending",
      generation: 1,
      consent: { acceptedAt: new Date(), wording: input.consentWording },
    });
    const job = await RenderJobManager.createSheetJob(
      character,
      usable.map((a) => a.storageKey)
    );
    return { character, job };
  }

  /** The included redo. A new sheet is a new generation; the old one is never overwritten. */
  static async regenerateSheet(character: CharacterDoc): Promise<RenderJobDoc> {
    if (character.status === "pending") {
      throw new ConflictError("A sheet is already being generated", "sheet_in_progress");
    }
    const assets = await AssetRepo.findManyByIds(character.assetIds);
    return RenderJobManager.createSheetJob(
      character,
      assets.map((a) => a.storageKey)
    );
  }

  static async rename(character: CharacterDoc, label: string): Promise<CharacterDoc> {
    const updated = await Repo.rename(character._id, label);
    if (updated === null) throw new NotFoundError("Character not found", "character_not_found");
    return updated;
  }

  static async remove(character: CharacterDoc): Promise<void> {
    await Repo.softDelete(character._id);
  }

  /** `sheetKeys` stays server-side: the sheet is for the vendor, not the browser. */
  static toResponse(character: CharacterDoc): CharacterResponse {
    return {
      _id: character._id.toString(),
      userId: character.userId.toString(),
      label: character.label,
      assetIds: character.assetIds.map((id) => id.toString()),
      photoCount: character.photoCount,
      status: character.status,
      generation: character.generation,
      consent: {
        acceptedAt: character.consent.acceptedAt.toISOString(),
        wording: character.consent.wording,
      },
      deletedAt: character.deletedAt?.toISOString() ?? null,
      createdAt: character.createdAt.toISOString(),
    };
  }
}
