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
import { useQuery } from "@tanstack/react-query";
import { request } from "../common/api";

/** A render takes minutes, so its status is checked this often while it runs. */
const STATUS_POLL_MS = 3 * 1000;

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

/** The newest render of a project, polled until it finishes or fails to load. `null` polls nothing. */
export function useRenderStatus(id: ObjectIdString | null) {
  return useQuery({
    queryKey: ["projects", id, "status"],
    queryFn: () => findStatus(id as ObjectIdString),
    enabled: id !== null,
    refetchInterval: (query) => {
      const { data, status } = query.state;
      if (status === "error" || (data && isFinished(data.status))) return false;
      return STATUS_POLL_MS;
    },
  });
}
