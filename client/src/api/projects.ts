import {
  type CreateProjectBody,
  type ObjectIdString,
  type Project,
  projectListSchema,
  projectSchema,
  projectStatusSchema,
  type RenderJobStatus,
  type RenderJobStatusResponse,
  type RequestRenderBody,
  renderJobStatusResponseSchema,
  renderJobStatusSchema,
  type UpdateOverlayBody,
} from "@creator/shared";
import { type QueryClient, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiHref, request } from "../common/api";
import { keepSignedUrl } from "../common/keepSignedUrl";
import { meQueryKey } from "./users";

/** A render takes minutes, so its status is checked this often while it runs. */
const STATUS_POLL_MS = 3 * 1000;

/** After a failed status fetch (a network blip), it is tried again this often. */
const STATUS_RETRY_MS = 10 * 1000;

/** The My videos list, while any video on it is being made. */
const LIST_POLL_MS = 5 * 1000;

/** Poster and video URLs are signed for an hour; refetching every half hour swaps them first. */
const REFRESH_MS = 30 * 60 * 1000;

/**
 * The server marks a job and its project failed before it refunds, so a
 * balance read the moment it stops can miss the refund. It is read again
 * this much later.
 */
export const REFUND_SETTLE_MS = 3 * 1000;

/** One page holds them all: the server caps `limit` at 100. */
const LIST_LIMIT = 100;

const listQueryKey = ["projects", "list"] as const;

/** Newest first. */
export function listByUser(): Promise<Project[]> {
  return request("/api/projects", projectListSchema, { params: { limit: LIST_LIMIT } });
}

export function findById(id: ObjectIdString): Promise<Project> {
  return request(`/api/projects/${id}`, projectSchema);
}

/** Opened by the browser: the server redirects to a short-lived signed URL, named after the video. */
export function downloadHref(id: ObjectIdString): string {
  return apiHref(`/api/projects/${id}/download`);
}

/** The public page guests open. The slug never changes, so the link stays good through re-renders. */
export function shareHref(shareSlug: string): string {
  return apiHref(`/s/${encodeURIComponent(shareSlug)}`);
}

/**
 * Fetched on every visit, since a render started elsewhere changes it, and
 * polled while a video is being made so its card turns ready on its own.
 * When one stops being made the server may have refunded it, so the
 * header's balance is fetched again, then once more after the refund lands.
 */
export function useProjects() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: listQueryKey,
    queryFn: async () => {
      const before = queryClient.getQueryData<Project[]>(listQueryKey) ?? [];
      const after = await listByUser();
      if (leftRendering(before, after)) refetchBalance(queryClient);
      return after.map(keepUrls);
    },
    refetchInterval: (query) =>
      query.state.data?.some((p) => p.status === projectStatusSchema.enum.rendering)
        ? LIST_POLL_MS
        : REFRESH_MS,
  });
}

/**
 * Read once, fresh, for the Template page to reopen. Never served from an
 * old cache entry, and never refetched behind the page's back: a refetch of
 * a failed read turns it pending again, which would unmount a form that is
 * showing its render's progress. `null` fetches nothing.
 */
export function useProject(id: ObjectIdString | null) {
  return useQuery({
    queryKey: ["projects", id],
    queryFn: id === null ? skipToken : () => findById(id),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function videoQueryKey(id: ObjectIdString | null) {
  return ["projects", id, "video"];
}

/**
 * One video, for its own page. Polled while a change to it is being made,
 * so the page shows the new video on its own; otherwise refetched every
 * half hour, before its signed URLs expire. When it stops being made the
 * server may have refunded it, so the balance is fetched again. `null`
 * fetches nothing.
 */
export function useVideo(id: ObjectIdString | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: videoQueryKey(id),
    queryFn:
      id === null
        ? skipToken
        : async () => {
            const before = queryClient.getQueryData<Project>(videoQueryKey(id));
            const after = await findById(id);
            if (before && leftRendering([before], [after])) refetchBalance(queryClient);
            return keepUrls(after);
          },
    refetchInterval: (query) =>
      query.state.data?.status === projectStatusSchema.enum.rendering ? STATUS_POLL_MS : REFRESH_MS,
  });
}

/** Read now, then again once a refund has had time to land. */
function refetchBalance(queryClient: QueryClient) {
  const refetchMe = () => queryClient.invalidateQueries({ queryKey: meQueryKey });
  refetchMe();
  window.setTimeout(refetchMe, REFUND_SETTLE_MS);
}

/**
 * A new poster or export comes with a new `updatedAt`, so the pair names
 * one file. Kept, a playing video's `src` doesn't change on every poll.
 */
function keepUrls(project: Project): Project {
  const file = `${project._id}:${project.updatedAt}`;
  return {
    ...project,
    posterUrl: project.posterUrl && keepSignedUrl(`${file}:poster`, project.posterUrl),
    videoUrl: project.videoUrl && keepSignedUrl(`${file}:video`, project.videoUrl),
  };
}

function leftRendering(before: Project[], after: Project[]): boolean {
  const rendering = projectStatusSchema.enum.rendering;
  const was = new Set(before.filter((p) => p.status === rendering).map((p) => p._id));
  return after.some((p) => was.has(p._id) && p.status !== rendering);
}

/** Free: a draft holds the answers. Nothing is charged until `requestRender`. */
export function create(body: CreateProjectBody): Promise<Project> {
  return request("/api/projects", projectSchema, { method: "POST", data: body });
}

/**
 * The paid call. Answers 202 with the job's status. A second call on the
 * same project while it renders is refused (`render_in_progress`) before
 * any charge, which is what makes a retry on the same project safe.
 * `overlayConfig` is the look the new video's text is drawn in; left out,
 * the stored one is kept.
 */
export function requestRender({
  id,
  ...body
}: RequestRenderBody & { id: ObjectIdString }): Promise<RenderJobStatusResponse> {
  return request(`/api/projects/${id}/render`, renderJobStatusResponseSchema, {
    method: "POST",
    data: body,
  });
}

/**
 * The free call: the text's look and the `overlay` answers, redrawn over
 * the video in a few seconds. The project comes back `rendering` until the
 * new file lands. A changed `diegetic` answer is refused (`diegetic_change`):
 * that one goes to `requestRender`.
 */
export function updateOverlay({
  id,
  ...body
}: UpdateOverlayBody & { id: ObjectIdString }): Promise<Project> {
  return request(`/api/projects/${id}/overlay`, projectSchema, { method: "PATCH", data: body });
}

export function findStatus(id: ObjectIdString): Promise<RenderJobStatusResponse> {
  return request(`/api/projects/${id}/status`, renderJobStatusResponseSchema);
}

/** Whether a job has stopped for good: done, refused or failed. */
export function isFinished(status: RenderJobStatus): boolean {
  return (
    status !== renderJobStatusSchema.enum.queued && status !== renderJobStatusSchema.enum.processing
  );
}

export function statusQueryKey(id: ObjectIdString | null) {
  return ["projects", id, "status"];
}

/**
 * The newest render of a project, polled until it finishes; a failed fetch
 * is retried more slowly. `null` polls nothing. `pastJobId` is a job that
 * came before the one being waited for: it is polled past, not stopped at.
 */
export function useRenderStatus(
  id: ObjectIdString | null,
  pastJobId: ObjectIdString | null = null
) {
  return useQuery({
    queryKey: statusQueryKey(id),
    queryFn: id === null ? skipToken : () => findStatus(id),
    refetchInterval: (query) => {
      const { data, status } = query.state;
      if (data && data.jobId !== pastJobId && isFinished(data.status)) return false;
      return status === "error" ? STATUS_RETRY_MS : STATUS_POLL_MS;
    },
  });
}
