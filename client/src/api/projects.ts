import {
  type CreateProjectBody,
  type FieldValues,
  type ObjectIdString,
  type Project,
  projectSchema,
  type RenderJobStatus,
  type RenderJobStatusResponse,
  renderJobStatusResponseSchema,
  renderJobStatusSchema,
} from "@creator/shared";
import { skipToken, useQuery } from "@tanstack/react-query";
import { request } from "../common/api";

/** A render takes minutes, so its status is checked this often while it runs. */
const STATUS_POLL_MS = 3 * 1000;

/** After a failed status fetch (a network blip), it is tried again this often. */
const STATUS_RETRY_MS = 10 * 1000;

/** Free: a draft holds the answers. Nothing is charged until `requestRender`. */
export function create(body: CreateProjectBody): Promise<Project> {
  return request("/api/projects", projectSchema, { method: "POST", data: body });
}

/**
 * The paid call. Answers 202 with the job's status. A second call on the
 * same project while it renders is refused (`render_in_progress`) before
 * any charge, which is what makes a retry on the same project safe.
 */
export function requestRender({
  id,
  fieldValues,
}: {
  id: ObjectIdString;
  fieldValues: FieldValues;
}): Promise<RenderJobStatusResponse> {
  return request(`/api/projects/${id}/render`, renderJobStatusResponseSchema, {
    method: "POST",
    data: { fieldValues },
  });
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
