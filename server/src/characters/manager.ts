import { characterConsent, characterStatusSchema, moderationStatusSchema } from "@creator/shared";
import type { Types } from "mongoose";
import { Repo as AssetRepo } from "../assets/repo.js";
import type { AssetDoc } from "../assets/types.js";
import { sheetStorageKeys } from "../media/sheetSplit.js";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { Repo as RenderJobRepo } from "../renderJobs/repo.js";
import type { RenderJobDoc } from "../renderJobs/types.js";
import { getStorage } from "../storage/index.js";
import { BadRequestError, ConflictError } from "../utils/customErrors.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Repo } from "./repo.js";
import type { CharacterDoc, CreateCharacterInput } from "./types.js";

export const MIN_USABLE_PHOTOS = 3;

/** Long enough that a character created a second ago still has its job write in flight. */
export const ORPHAN_AFTER_MS = 5 * 60 * 1000;

/** How long a deleted character's likeness is kept before it is gone for good. */
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export class Manager {
  static findById(id: Types.ObjectId, userId: Types.ObjectId): Promise<CharacterDoc> {
    return Repo.findById(id, userId);
  }

  static listByUser(userId: Types.ObjectId, page: PaginationQuery): Promise<CharacterDoc[]> {
    return Repo.listByUser(userId, page);
  }

  /**
   * Three *usable* photos, counted after checks rather than at upload. Until
   * the Rekognition step exists every photo with `moderation: ok` counts;
   * the sheet job is queued straight away, so a character is `pending` from
   * its first second and `ready` about forty seconds later.
   *
   * Two writes, character then job, with no transaction (Mongo runs
   * standalone). If the job write fails, the character is left `pending`
   * with nothing working on it; `failOrphans` finds it after
   * `ORPHAN_AFTER_MS` and marks it `failed`, so the user can retry.
   */
  static async create(
    userId: Types.ObjectId,
    newCharacter: CreateCharacterInput
  ): Promise<{ character: CharacterDoc; job: RenderJobDoc }> {
    if (newCharacter.consentVersion !== characterConsent.version) {
      throw new BadRequestError(
        "The consent text has changed; please accept it again",
        "consent_outdated"
      );
    }
    const assets = await AssetRepo.findManyOwned(newCharacter.assetIds, userId);
    const usable = usablePhotos(assets);

    const character = await Repo.create({
      userId,
      label: newCharacter.label,
      assetIds: usable.map((a) => a._id),
      consent: {
        version: characterConsent.version,
        wording: characterConsent.wording,
        acceptedAt: new Date(),
      },
    });
    const job = await RenderJobManager.createSheetJob(
      character,
      usable.map((a) => a.storageKey)
    );
    return { character, job };
  }

  /**
   * A new sheet is a new generation; the old one is never overwritten. The
   * photos are checked again, because moderation can change after the
   * character was made.
   */
  static async regenerateSheet(id: Types.ObjectId, userId: Types.ObjectId): Promise<RenderJobDoc> {
    const current = await Repo.findById(id, userId);
    const usable = usablePhotos(await AssetRepo.findManyOwned(current.assetIds, userId));
    const character = await Repo.claimForSheet(id, userId);
    if (character === null) {
      throw new ConflictError("A sheet is already being generated", "sheet_in_progress");
    }
    return RenderJobManager.createSheetJob(
      character,
      usable.map((a) => a.storageKey)
    );
  }

  static async deleteCharacter(id: Types.ObjectId, userId: Types.ObjectId): Promise<void> {
    await Repo.deleteCharacter(id, userId);
  }

  /**
   * Reconciler sweep. A character `pending` for longer than the cutoff with
   * no live sheet job was orphaned by a failed write; it is marked `failed`,
   * which is the state the user can retry from. Running twice is harmless:
   * the second run finds nothing pending.
   */
  static async failOrphans(now = new Date()): Promise<number> {
    const stale = await Repo.listPendingBefore(new Date(now.getTime() - ORPHAN_AFTER_MS));
    let failed = 0;
    for (const character of stale) {
      if (await RenderJobRepo.hasActiveSheetJob(character._id)) continue;
      await Repo.setStatus(character._id, characterStatusSchema.enum.failed);
      failed += 1;
    }
    return failed;
  }

  /**
   * Reconciler sweep. Thirty days after a soft delete, every sheet generation
   * is removed from storage and then the document itself. Storage first, so
   * a crash in between leaves a record the next run finds again, never
   * files nothing points to. The source photos stay in the user's library.
   */
  static async purgeDeleted(now = new Date()): Promise<number> {
    const expired = await Repo.listDeletedBefore(new Date(now.getTime() - RETENTION_MS));
    const storage = getStorage();
    for (const character of expired) {
      for (let generation = 1; generation <= character.generation; generation += 1) {
        const keys = sheetStorageKeys(character._id.toString(), generation);
        await Promise.all([keys.sheet, ...keys.panels].map((key) => storage.delete(key)));
      }
      await Repo.purge(character._id);
    }
    return expired.length;
  }
}

function usablePhotos(assets: AssetDoc[]): AssetDoc[] {
  const usable = assets.filter(
    (a) => a.moderation === moderationStatusSchema.enum.ok && a.qualityPassed !== false
  );
  if (usable.length < MIN_USABLE_PHOTOS) {
    throw new BadRequestError(
      `At least ${MIN_USABLE_PHOTOS} usable photos are needed; ${usable.length} passed checks`,
      "not_enough_photos"
    );
  }
  return usable;
}
