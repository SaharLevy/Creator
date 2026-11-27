import {
  type Asset,
  isUsablePhoto,
  MAX_PHOTOS,
  moderationStatusSchema,
  type ObjectIdString,
  uploadUrlBodySchema,
} from "@creator/shared";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { deleteAsset, upload } from "../../api/assets";

/** Where one photo stands: being uploaded and checked, usable, refused by checks, or never arrived. */
export const photoStateSchema = z.enum(["checking", "usable", "unusable", "failed"]);
export type PhotoState = z.infer<typeof photoStateSchema>;

/** Why some of the files just picked were left out. */
export const refusalSchema = z.enum(["wrongType", "tooMany"]);
export type Refusal = z.infer<typeof refusalSchema>;

export type Photo = {
  key: string;
  previewUrl: string;
  state: PhotoState;
  assetId: ObjectIdString | null;
};

/**
 * The photos on the form. Each one uploads as soon as it is picked, so the
 * usable count is known before submit. Only usable ones are sent. A photo
 * is removed from storage when taken off the form; one left behind by
 * leaving the page stays unused, like any upload never confirmed.
 */
export function usePhotos() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const previews = useRef(new Set<string>());
  const removed = useRef(new Set<string>());

  useEffect(() => {
    const urls = previews.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, []);

  function update(key: string, change: Partial<Photo>) {
    setPhotos((current) => current.map((p) => (p.key === key ? { ...p, ...change } : p)));
  }

  function add(files: File[]) {
    const typed = files.flatMap((file) => {
      const contentType = uploadUrlBodySchema.shape.contentType.safeParse(file.type);
      return contentType.success ? [{ file, contentType: contentType.data }] : [];
    });
    const taken = typed.slice(0, Math.max(MAX_PHOTOS - photos.length, 0));
    setRefusal(refusalOf(files.length, typed.length, taken.length));

    for (const { file, contentType } of taken) {
      const photo: Photo = {
        key: crypto.randomUUID(),
        previewUrl: URL.createObjectURL(file),
        state: photoStateSchema.enum.checking,
        assetId: null,
      };
      previews.current.add(photo.previewUrl);
      setPhotos((current) => [...current, photo]);
      upload(file, contentType).then(
        (asset) => {
          if (removed.current.has(photo.key)) {
            discard(asset._id);
          } else {
            update(photo.key, { assetId: asset._id, state: stateOf(asset) });
          }
        },
        () => update(photo.key, { state: photoStateSchema.enum.failed })
      );
    }
  }

  /**
   * Allowed mid-upload, so a stalled upload never blocks the form. An upload
   * that lands after its tile is gone is deleted then.
   */
  function remove(photo: Photo) {
    URL.revokeObjectURL(photo.previewUrl);
    previews.current.delete(photo.previewUrl);
    removed.current.add(photo.key);
    setPhotos((current) => current.filter((p) => p.key !== photo.key));
    setRefusal(null);
    if (photo.assetId) discard(photo.assetId);
  }

  const usableIds = photos.flatMap((p) =>
    p.state === photoStateSchema.enum.usable && p.assetId ? [p.assetId] : []
  );
  const checking = photos.some((p) => p.state === photoStateSchema.enum.checking);

  return { photos, refusal, usableIds, checking, add, remove };
}

/** A failed delete only leaves an unused file behind, like an upload never confirmed. */
function discard(id: ObjectIdString) {
  deleteAsset(id).catch(() => undefined);
}

/**
 * Moderation still `pending` after confirm stays "checking". Today confirm
 * passes every photo at once; when moderation runs in the background, this
 * form needs a way to hear its result.
 */
function stateOf(asset: Asset): PhotoState {
  if (asset.moderation === moderationStatusSchema.enum.pending) {
    return photoStateSchema.enum.checking;
  }
  return isUsablePhoto(asset) ? photoStateSchema.enum.usable : photoStateSchema.enum.unusable;
}

/** Wrong file types are named first: removing a photo will not make room for those. */
function refusalOf(picked: number, typed: number, taken: number): Refusal | null {
  if (typed < picked) return refusalSchema.enum.wrongType;
  if (taken < typed) return refusalSchema.enum.tooMany;
  return null;
}
