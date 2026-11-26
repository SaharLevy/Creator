import {
  type Character,
  characterListSchema,
  characterSchema,
  characterStatusSchema,
  type ObjectIdString,
} from "@creator/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

/** A new sheet from the same photos: the "Try again" on a failed character. */
export function regenerateSheet(id: ObjectIdString): Promise<Character> {
  return request(`/api/characters/${id}/regenerate`, characterSchema, {
    method: "POST",
    data: {},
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
      return after;
    },
    staleTime: REFRESH_MS,
    refetchInterval: (query) =>
      query.state.data?.some((c) => c.status === characterStatusSchema.enum.pending)
        ? PENDING_POLL_MS
        : REFRESH_MS,
  });
}

export function useRegenerateSheet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: regenerateSheet,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: charactersQueryKey }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ]),
  });
}

/** Whether a character that was pending before this fetch no longer is. */
function leftPending(before: Character[], after: Character[]): boolean {
  const pending = characterStatusSchema.enum.pending;
  const wasPending = new Set(before.filter((c) => c.status === pending).map((c) => c._id));
  return after.some((c) => wasPending.has(c._id) && c.status !== pending);
}
