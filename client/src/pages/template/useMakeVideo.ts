import {
  errorCodeSchema,
  type FieldValues,
  type ObjectIdString,
  type Project,
  type RenderJobStatusResponse,
  renderJobStatusSchema,
} from "@creator/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { create, findStatus, isFinished, requestRender, statusQueryKey } from "../../api/projects";
import { meQueryKey } from "../../api/users";
import { ApiError } from "../../common/api";

type Draft = { projectId: ObjectIdString; characterId: ObjectIdString };

/** The render that was started, and the failed job it retries, if any. */
export type Started = { projectId: ObjectIdString; pastJobId: ObjectIdString | null };

/**
 * The paid button: a free draft project, then its render. A retry reuses
 * the project when the character is the same, so a click after a lost
 * response or a refusal can never start a second paid render: the server
 * refuses a project that is already rendering before it charges. That
 * refusal means the first click got through, so it counts as started.
 * A new character needs a new project; the old one stays as it was.
 * The project is kept after its render starts, so a retry after a failed
 * render renders the same project again instead of leaving a failed one.
 * A reused project is checked for a live job first: a render whose every
 * answer was lost may have finished since, and the server would charge for
 * it again. A second submit in the same tick joins the one in flight, held
 * in a ref because `isPending` has not turned true yet. A `resume` project
 * from My videos is that reused project from the start.
 */
export function useMakeVideo(templateId: ObjectIdString, resume: Project | null = null) {
  const queryClient = useQueryClient();
  const resumeCharacter = resume?.characterIds[0];
  const draft = useRef<Draft | null>(
    resume && resumeCharacter ? { projectId: resume._id, characterId: resumeCharacter } : null
  );
  const inFlight = useRef<Promise<Started> | null>(null);

  async function start(characterId: ObjectIdString, fieldValues: FieldValues): Promise<Started> {
    let pastJobId: ObjectIdString | null = null;
    if (draft.current?.characterId !== characterId) {
      const project = await create({ templateId, characterIds: [characterId], fieldValues });
      draft.current = { projectId: project._id, characterId };
    } else {
      const job = await findLatestJob(draft.current.projectId);
      if (job && isLive(job)) return { projectId: draft.current.projectId, pastJobId: null };
      pastJobId = job?.jobId ?? null;
    }
    const { projectId } = draft.current;
    try {
      await requestRender({ id: projectId, fieldValues });
    } catch (error) {
      if (!(await renderStarted(projectId, pastJobId, error))) throw error;
    }
    return { projectId, pastJobId };
  }

  return useMutation({
    mutationFn: async ({
      characterId,
      fieldValues,
    }: {
      characterId: ObjectIdString;
      fieldValues: FieldValues;
    }): Promise<Started> => {
      inFlight.current ??= start(characterId, fieldValues)
        .then((started) => {
          queryClient.removeQueries({ queryKey: statusQueryKey(started.projectId) });
          return started;
        })
        .finally(() => {
          inFlight.current = null;
        });
      return inFlight.current;
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}

/**
 * Whether a render call that failed got through anyway. `render_in_progress`
 * says so outright. A refusal (4xx) charged nothing. Anything else (no
 * response, a 5xx) may have come after the charge, so a job newer than the
 * one being retried decides.
 */
async function renderStarted(
  projectId: ObjectIdString,
  pastJobId: ObjectIdString | null,
  error: unknown
): Promise<boolean> {
  if (!(error instanceof ApiError)) return false;
  if (error.code === errorCodeSchema.enum.render_in_progress) return true;
  if (error.status >= 400 && error.status < 500) return false;
  const job = await findLatestJob(projectId);
  return job !== null && job.jobId !== pastJobId;
}

/** Running or done. A failed or refused job was refunded, so rendering again is a new charge the user asked for. */
function isLive(job: RenderJobStatusResponse): boolean {
  return !isFinished(job.status) || job.status === renderJobStatusSchema.enum.completed;
}

/**
 * The project's newest job, or `null` when it has none. Only
 * `render_job_not_found` means none: any other failure leaves it unknown,
 * and unknown is thrown, so the user retries instead of being charged on a
 * guess.
 */
async function findLatestJob(projectId: ObjectIdString): Promise<RenderJobStatusResponse | null> {
  try {
    return await findStatus(projectId);
  } catch (error) {
    if (error instanceof ApiError && error.code === errorCodeSchema.enum.render_job_not_found) {
      return null;
    }
    throw error;
  }
}
