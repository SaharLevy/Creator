import type { FieldValues, ObjectIdString, OverlayConfig } from "@creator/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { requestRender, updateOverlay } from "../../api/projects";
import { meQueryKey } from "../../api/users";

export type Edit = { fieldValues: FieldValues; overlayConfig: OverlayConfig; paid: boolean };

/**
 * A change to a finished video: free when only the text on top changes,
 * paid when an answer painted into the scene does. Either way the project
 * turns `rendering`, so every copy of it is fetched again and the page
 * polls until the new video lands. A paid click whose answer was lost is
 * safe to repeat: the server refuses a project that is already rendering
 * before it charges. A second click in the same tick joins the one in
 * flight, held in a ref because `isPending` has not turned true yet;
 * otherwise the server would charge it and then refund it.
 */
export function useEditVideo(id: ObjectIdString) {
  const queryClient = useQueryClient();
  const inFlight = useRef<Promise<unknown> | null>(null);
  return useMutation({
    mutationFn: ({ paid, ...body }: Edit): Promise<unknown> => {
      inFlight.current ??= (
        paid ? requestRender({ id, ...body }) : updateOverlay({ id, ...body })
      ).finally(() => {
        inFlight.current = null;
      });
      return inFlight.current;
    },
    onSettled: (_result, _error, { paid }) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      if (paid) queryClient.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}
