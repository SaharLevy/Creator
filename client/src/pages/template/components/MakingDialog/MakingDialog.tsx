import { type ObjectIdString, renderJobStatusSchema } from "@creator/shared";
import { Alert, Button, CircularProgress, Dialog, Typography } from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { isFinished, useRenderStatus } from "../../../../api/projects";
import { meQueryKey } from "../../../../api/users";
import { errorKey } from "../../../../common/errorKey";
import { paths } from "../../../../common/paths";
import { Actions, Body, Step, Steps } from "./MakingDialog.style";

/** How long the dialog shows only progress before it says the tab can be closed. */
const CLOSEABLE_AFTER_MS = 30 * 1000;

/**
 * The server marks a job failed before it refunds, so a balance read the
 * moment the job stops can miss the refund. It is read again this much later.
 */
const REFUND_SETTLE_MS = 3 * 1000;

/**
 * Live status of the render just started. A render takes minutes, so after
 * half a minute it says the user can leave: the video does not need this
 * page open. A failed render was refunded by the server, so the balance
 * is fetched again once the job stops.
 */
export function MakingDialog({
  projectId,
  pastJobId,
  label,
  onClose,
  onRetry,
}: {
  projectId: ObjectIdString;
  /** The failed job this render retries; until a newer one shows up, it is still queued. */
  pastJobId: ObjectIdString | null;
  label: string;
  onClose: () => void;
  /** After a failure: back to the form, to try again. */
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const status = useRenderStatus(projectId, pastJobId);
  const [closeable, setCloseable] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setCloseable(true), CLOSEABLE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const job = status.data?.jobId === pastJobId ? undefined : status.data;
  const finished = job ? isFinished(job.status) : false;
  const done = job?.status === renderJobStatusSchema.enum.completed;
  const processing = job?.status === renderJobStatusSchema.enum.processing;
  const turnedDown = job?.status === renderJobStatusSchema.enum.nsfw;

  useEffect(() => {
    if (!finished) return;
    const refetchMe = () => queryClient.invalidateQueries({ queryKey: meQueryKey });
    refetchMe();
    const timer = window.setTimeout(refetchMe, REFUND_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [finished, queryClient]);

  return (
    <Dialog open onClose={onClose} aria-labelledby="making-title" fullWidth maxWidth="xs">
      <Body>
        <Typography id="making-title" variant="h5" component="h2">
          {done ? t("makeVideo.making.done") : t("makeVideo.making.title")}
        </Typography>

        {!finished && (
          <Steps>
            <Step data-state={processing ? "done" : "active"}>
              {!processing && <CircularProgress size={20} />}
              {t("makeVideo.making.queued")}
            </Step>
            <Step data-state={processing ? "active" : "waiting"}>
              {processing && <CircularProgress size={20} />}
              {t("makeVideo.making.processing", { label })}
            </Step>
          </Steps>
        )}

        {status.error && <Alert severity="error">{t(errorKey(status.error))}</Alert>}
        {finished && !done && (
          <Alert severity="error">
            {t(turnedDown ? "makeVideo.making.turnedDown" : "makeVideo.making.failed")}
          </Alert>
        )}
        {!finished && !closeable && (
          <Typography variant="body2" color="text.secondary">
            {t("makeVideo.making.held")}
          </Typography>
        )}
        {!finished && closeable && <Typography>{t("makeVideo.making.closeable")}</Typography>}

        <Actions>
          {(finished || closeable) && (
            <Button component={Link} to={paths.home} variant="contained">
              {t("makeVideo.making.browse")}
            </Button>
          )}
          {finished && !done && (
            <Button variant="outlined" onClick={onRetry}>
              {t("makeVideo.making.back")}
            </Button>
          )}
        </Actions>
      </Body>
    </Dialog>
  );
}
