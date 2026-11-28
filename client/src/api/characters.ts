import {
  type Character,
  type CreateCharacterBody,
  characterListSchema,
  characterSchema,
  characterStatusSchema,
  type ObjectIdString,
  type RegenerateSheetBody,
} from "@creator/shared";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "../common/api";
import { meQueryKey } from "./users";

/** The `/api/characters` routes. Every query of the list shares this key. */
const charactersQueryKey = ["characters"] as const;

/** One page holds them all: the server caps `limit` at 100, far more than anyone's family. */
const LIST_LIMIT = 100;

/** A sheet takes about forty seconds, so a pending one is checked this often. */
const PENDING_POLL_MS = 5 * 1000;

/** Face URLs are signed for an hour; refetching every half hour swaps them first. */
const REFRESH_MS = 30 * 60 * 1000;

export function listByUser(): Promise<Character[]> {
  return request("/api/characters", characterListSchema, { params: { limit: LIST_LIMIT } });
}

/** Answers 202: the character is `pending` until its sheet lands. */
export function create(body: CreateCharacterBody): Promise<Character> {
  return request("/api/characters", characterSchema, { method: "POST", data: body });
}

/**
 * A new sheet. Without `newPhotos` it is made from the same photos (the
 * "Try again" on a failed character); with them, from other photos.
 */
export function regenerateSheet({
  id,
  newPhotos,
}: {
  id: ObjectIdString;
} & RegenerateSheetBody): Promise<Character> {
  return request(`/api/characters/${id}/regenerate`, characterSchema, {
    method: "POST",
    data: { newPhotos },
  });
}

/**
 * Polls while any character is still being made, so its card turns ready on
 * its own. When one stops being pending the server may have refunded its
 * sheet, so the header's balance is fetched again.
 */
export function useCharacters() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: charactersQueryKey,
    queryFn: async () => {
      const before = queryClient.getQueryData<Character[]>(charactersQueryKey) ?? [];
      const after = await listByUser();
      if (leftPending(before, after)) queryClient.invalidateQueries({ queryKey: meQueryKey });
      return keepFaceUrls(after);
    },
    staleTime: REFRESH_MS,
    refetchInterval: (query) =>
      query.state.data?.some((c) => c.status === characterStatusSchema.enum.pending)
        ? PENDING_POLL_MS
        : REFRESH_MS,
  });
}

/**
 * Both charge a sheet, so the list and the header's balance are fetched
 * again. On error too: a 5xx can arrive after the charge, and a stale list
 * invites a second paid submit. The refetch is not awaited, so the caller
 * moves on at once instead of re-rendering a form whose character just
 * turned pending.
 */
export function useCreateCharacter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: create,
    meta: { inlineError: true },
    onSettled: () => {
      refetchAfterCharge(queryClient);
    },
  });
}

export function useRegenerateSheet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: regenerateSheet,
    onSettled: () => {
      refetchAfterCharge(queryClient);
    },
  });
}

function refetchAfterCharge(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: charactersQueryKey }),
    queryClient.invalidateQueries({ queryKey: meQueryKey }),
  ]);
}

/**
 * Whether the server would take other photos for this character: its sheet
 * was turned down or failed, and it never had one (`character_has_sheet`
 * otherwise). The card's link and the replace form both ask this.
 */
export function canChoosePhotos(character: Character): boolean {
  const stuck =
    character.status === characterStatusSchema.enum.rejected ||
    character.status === characterStatusSchema.enum.failed;
  return stuck && !character.faceUrl;
}

/**
 * The first URL each face was signed with, and when. The server signs a new
 * URL on every fetch, so without this every image reloads on each 5-second
 * poll. A face is the same file for one character and generation.
 */
const faceUrls = new Map<string, { url: string; at: number }>();

/** Reuses a face's earlier URL while it is under half its hour-long life. */
function keepFaceUrls(characters: Character[]): Character[] {
  const now = Date.now();
  return characters.map((character) => {
    if (!character.faceUrl) return character;
    const key = `${character._id}:${character.generation}`;
    const kept = faceUrls.get(key);
    if (kept && now - kept.at < REFRESH_MS) return { ...character, faceUrl: kept.url };
    faceUrls.set(key, { url: character.faceUrl, at: now });
    return character;
  });
}

/** Whether a character that was pending before this fetch no longer is. */
function leftPending(before: Character[], after: Character[]): boolean {
  const pending = characterStatusSchema.enum.pending;
  const wasPending = new Set(before.filter((c) => c.status === pending).map((c) => c._id));
  return after.some((c) => wasPending.has(c._id) && c.status !== pending);
}
