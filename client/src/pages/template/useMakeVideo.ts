import { errorCodeSchema, type FieldValues, type ObjectIdString } from "@creator/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { create, findStatus, requestRender } from "../../api/projects";
import { meQueryKey } from "../../api/users";
import { ApiError } from "../../common/api";

type Draft = { projectId: ObjectIdString; characterId: ObjectIdString };

/**
 * The paid button: a free draft project, then its render. A retry reuses
 * the draft when the character is the same, so a click after a lost
 * response or a refusal can never start a second paid render: the server
 * refuses a project that is already rendering before it charges. That
 * refusal means the first click got through, so it counts as started.
 * A new character needs a new draft; the old one stays as an unmade draft.
 * Once a render starts the draft is let go, so another click is a new video.
 * A reused draft is checked for a job first: a render whose every answer was
 * lost may have finished since, and the server would charge for it again.
 * A ref, not `isPending`, refuses a second submit in the same tick.
 */
export function useMakeVideo(templateId: ObjectIdString) {
  const queryClient = useQueryClient();
  const draft = useRef<Draft | null>(null);
  const inFlight = useRef(false);

  async function start(characterId: ObjectIdString, fieldValues: FieldValues) {
    if (draft.current?.characterId !== characterId) {
      const project = await create({ templateId, characterIds: [characterId], fieldValues });
      draft.current = { projectId: project._id, characterId };
    } else if (await hasJob(draft.current.projectId)) {
      return draft.current.projectId;
    }
    const { projectId } = draft.current;
    try {
      await requestRender({ id: projectId, fieldValues });
    } catch (error) {
      if (!(await renderStarted(projectId, error))) throw error;
    }
    return projectId;
  }

  return useMutation({
    mutationFn: async ({
      characterId,
      fieldValues,
    }: {
      characterId: ObjectIdString;
      fieldValues: FieldValues;
    }): Promise<ObjectIdString> => {
      if (inFlight.current) throw new Error("A render request is already in flight");
      inFlight.current = true;
      try {
        const projectId = await start(characterId, fieldValues);
        draft.current = null;
        return projectId;
      } finally {
        inFlight.current = false;
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}

/**
 * Whether a render call that failed got through anyway. `render_in_progress`
 * says so outright. A refusal (4xx) charged nothing. Anything else (no
 * response, a 5xx) may have come after the charge, so the project's status
 * decides: a draft only ever has a job if this render made one.
 */
async function renderStarted(projectId: ObjectIdString, error: unknown): Promise<boolean> {
  if (!(error instanceof ApiError)) return false;
  if (error.code === errorCodeSchema.enum.render_in_progress) return true;
  if (error.status >= 400 && error.status < 500) return false;
  return hasJob(projectId);
}

/**
 * Whether the project has a render job. Only `render_job_not_found` means
 * none: any other failure leaves it unknown, and unknown is thrown, so the
 * user retries instead of being charged on a guess.
 */
async function hasJob(projectId: ObjectIdString): Promise<boolean> {
  try {
    await findStatus(projectId);
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.code === errorCodeSchema.enum.render_job_not_found) {
      return false;
    }
    throw error;
  }
}
