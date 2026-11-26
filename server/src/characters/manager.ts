import {
  characterConsent,
  characterStatusSchema,
  errorCodeSchema,
  ledgerReasonSchema,
  MIN_USABLE_PHOTOS,
  moderationStatusSchema,
  SHEET_COST_CREDITS,
} from "@creator/shared";
import type { Types } from "mongoose";
import { Repo as AssetRepo } from "../assets/repo.js";
import type { AssetDoc } from "../assets/types.js";
import { Manager as LedgerManager } from "../creditLedger/manager.js";
import { sheetStorageKeys } from "../media/sheetSplit.js";
import { Manager as RenderJobManager } from "../renderJobs/manager.js";
import { Repo as RenderJobRepo } from "../renderJobs/repo.js";
import type { SheetJobDoc } from "../renderJobs/types.js";
import { getStorage } from "../storage/index.js";
import { BadRequestError, ConflictError } from "../utils/customErrors.js";
import { toIdString } from "../utils/ids.js";
import type { PaginationQuery } from "../utils/validators.js";
import { Repo } from "./repo.js";
import type {
  CharacterData,
  CharacterDoc,
  CharacterResponse,
  CreateCharacterInput,
  NewPhotosInput,
} from "./types.js";

/** Long enough that a character created a second ago still has its job write in flight. */
export const ORPHAN_AFTER_MS = 5 * 60 * 1000;

/** The face URL on a character's card: long enough for one visit. */
const BROWSER_URL_TTL_SECONDS = 60 * 60;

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
   * It costs `SHEET_COST_CREDITS` (shared), 1: a credit sells for $0.50
   * (decided 2026-11-23), about 3.6× the ~$0.14 sheet call. Whether the
   * first sheet is free is still open. The margin lives here, not in
   * shared, because the client imports shared.
   *
   * Two writes, character then job, with no transaction (those are kept
   * to credit moves). If the job write fails, the character is left `pending`
   * with nothing working on it; `failOrphans` finds it after
   * `ORPHAN_AFTER_MS` and marks it `failed`, so the user can retry, and
   * `LedgerManager.settle` refunds its charge. A character write that fails
   * is refunded at once: no job can exist yet.
   */
  static async create(
    userId: Types.ObjectId,
    newCharacter: CreateCharacterInput
  ): Promise<{ character: CharacterDoc; job: SheetJobDoc }> {
    const consent = currentConsent(newCharacter.consentVersion);
    const assets = await AssetRepo.findManyOwned(newCharacter.assetIds, userId);
    const usable = usablePhotos(assets);
    const charge = await LedgerManager.charge(
      userId,
      SHEET_COST_CREDITS,
      ledgerReasonSchema.enum.sheet
    );

    let character: CharacterDoc;
    try {
      character = await Repo.create({
        userId,
        label: newCharacter.label,
        assetIds: usable.map((a) => a._id),
        consent,
      });
    } catch (err) {
      await LedgerManager.refund(userId, charge);
      throw err;
    }
    const job = await RenderJobManager.createSheetJob(
      character,
      usable.map((a) => a.storageKey),
      charge
    );
    return { character, job };
  }

  /**
   * A new sheet is a new generation; the old one is never overwritten. The
   * photos are checked again, because moderation can change after the
   * character was made. That check throws before the charge and the claim,
   * so too few usable photos never costs credits or reaches the vendor. A
   * request that loses the claim race is refunded at once.
   *
   * With `newPhotos`, the sheet is made from those instead, and they replace
   * the character's photos and its consent record in the claim's write.
   * Only for a character that has never had a sheet (decided 2026-11-26):
   * the photos may be of another person, and a character must never show
   * one person's sheet under another person's consent. One with a sheet is
   * deleted and made again instead.
   */
  static async regenerateSheet(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    newPhotos?: NewPhotosInput
  ): Promise<{ character: CharacterDoc; job: SheetJobDoc }> {
    const consent = newPhotos ? currentConsent(newPhotos.consentVersion) : undefined;
    const current = await Repo.findById(id, userId);
    if (current.status === characterStatusSchema.enum.pending) {
      throw new ConflictError(errorCodeSchema.enum.sheet_in_progress);
    }
    if (newPhotos && current.sheetKeys.length > 0) {
      throw new ConflictError(errorCodeSchema.enum.character_has_sheet);
    }
    const photoIds = newPhotos?.assetIds ?? current.assetIds;
    const usable = usablePhotos(await AssetRepo.findManyOwned(photoIds, userId));
    const charge = await LedgerManager.charge(
      userId,
      SHEET_COST_CREDITS,
      ledgerReasonSchema.enum.sheet
    );
    const character = await Repo.claimForSheet(
      id,
      userId,
      current.assetIds,
      consent && { assetIds: usable.map((a) => a._id), consent }
    );
    if (!character) {
      await LedgerManager.refund(userId, charge);
      throw new ConflictError(errorCodeSchema.enum.sheet_in_progress);
    }
    const job = await RenderJobManager.createSheetJob(
      character,
      usable.map((a) => a.storageKey),
      charge
    );
    return { character, job };
  }

  static rename(id: Types.ObjectId, userId: Types.ObjectId, label: string): Promise<CharacterDoc> {
    return Repo.rename(id, userId, label);
  }

  static async deleteCharacter(id: Types.ObjectId, userId: Types.ObjectId): Promise<void> {
    await Repo.deleteCharacter(id, userId);
  }

  /**
   * `sheetKeys` never leaves the server: the client has no use for the
   * vendor's inputs. Only the face panel goes out, as a signed URL, for the
   * character's card; `sheetKeys[0]` is the face (see `sheetPanelSchema`).
   */
  static async toResponse(character: CharacterDoc): Promise<CharacterResponse> {
    const faceKey = character.sheetKeys[0];
    return {
      _id: toIdString(character._id),
      userId: toIdString(character.userId),
      label: character.label,
      assetIds: character.assetIds.map(toIdString),
      status: character.status,
      generation: character.generation,
      faceUrl: faceKey
        ? await getStorage().signedBrowserUrl(faceKey, BROWSER_URL_TTL_SECONDS)
        : null,
      consent: {
        version: character.consent.version,
        wording: character.consent.wording,
        acceptedAt: character.consent.acceptedAt.toISOString(),
      },
      deletedAt: character.deletedAt?.toISOString() ?? null,
      createdAt: character.createdAt.toISOString(),
    };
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
      if (await Repo.failOrphan(character._id)) failed += 1;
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
    for (const character of expired) {
      for (let generation = 1; generation <= character.generation; generation += 1) {
        const keys = sheetStorageKeys(character._id.toString(), generation);
        await RenderJobManager.deleteSheetFiles(keys);
      }
      await Repo.purge(character._id);
    }
    return expired.length;
  }
}

/**
 * The consent record, always the server's own wording. A client showing an
 * old text sends an old version and is refused.
 */
function currentConsent(consentVersion: string): CharacterData["consent"] {
  if (consentVersion !== characterConsent.version) {
    throw new BadRequestError(errorCodeSchema.enum.consent_outdated);
  }
  return {
    version: characterConsent.version,
    wording: characterConsent.wording,
    acceptedAt: new Date(),
  };
}

function usablePhotos(assets: AssetDoc[]): AssetDoc[] {
  const usable = assets.filter(
    (a) => a.moderation === moderationStatusSchema.enum.ok && a.qualityPassed !== false
  );
  if (usable.length < MIN_USABLE_PHOTOS) {
    throw new BadRequestError(errorCodeSchema.enum.not_enough_photos, [
      `assetIds: ${usable.length} of ${MIN_USABLE_PHOTOS} needed photos passed checks`,
    ]);
  }
  return usable;
}
