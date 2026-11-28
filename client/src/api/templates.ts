import {
  errorCodeSchema,
  type Template,
  templateListSchema,
  templateSchema,
} from "@creator/shared";
import { useQuery } from "@tanstack/react-query";
import { ApiError, request } from "../common/api";

/** One page holds the whole gallery: the server caps `limit` at 100, more than the catalogue has. */
const GALLERY_LIMIT = 100;

/**
 * The image URLs inside a template are signed for an hour. Refetching every
 * half hour, even on a tab left open and idle, swaps them before they expire.
 */
const REFRESH_MS = 30 * 60 * 1000;

export function listLive(): Promise<Template[]> {
  return request("/api/templates", templateListSchema, { params: { limit: GALLERY_LIMIT } });
}

/** The home hero, or `null` when nothing is featured: no hero is a normal state, not an error. */
export async function findFeatured(): Promise<Template | null> {
  try {
    return await request("/api/templates/featured", templateSchema);
  } catch (error) {
    if (error instanceof ApiError && error.code === errorCodeSchema.enum.template_not_found) {
      return null;
    }
    throw error;
  }
}

/** A live template; a draft or retired one answers `template_not_found`. */
export function findLiveBySlug(slug: string): Promise<Template> {
  return request(`/api/templates/${encodeURIComponent(slug)}`, templateSchema);
}

export function useTemplate(slug: string) {
  return useQuery({
    queryKey: ["templates", "slug", slug],
    queryFn: () => findLiveBySlug(slug),
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });
}

export function useLiveTemplates() {
  return useQuery({
    queryKey: ["templates", "live"],
    queryFn: listLive,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });
}

export function useFeaturedTemplate() {
  return useQuery({
    queryKey: ["templates", "featured"],
    queryFn: findFeatured,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });
}
