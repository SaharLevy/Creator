import {
  failureCodeSchema,
  type Project,
  type ProjectStatus,
  projectStatusSchema,
  type Template,
} from "@creator/shared";
import { Button, CircularProgress, IconButton, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { downloadHref } from "../../../../api/projects";
import { copyShareLink } from "../../../../common/copyShareLink";
import { templatePath, videoPath } from "../../../../common/paths";
import { Silhouette } from "../../../../common/Silhouette/Silhouette";
import { StatusMark } from "../../../../common/StatusMark/StatusMark";
import { timeAgo } from "../../../../common/timeAgo";
import { Actions, Card, Making, Meta, Picture, Status, Title } from "./VideoCard.style";

const MARKS: Record<ProjectStatus, string> = {
  [projectStatusSchema.enum.complete]: "M5 8.2l2 2 4-4.2",
  [projectStatusSchema.enum.rendering]: "M8 4.5V8l2.5 1.5",
  [projectStatusSchema.enum.failed]: "M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4",
  [projectStatusSchema.enum.draft]: "M5.5 8h5",
};

/**
 * One video and where it stands. A project with a poster has a video, opens
 * on its own page from the picture or the title, and
 * keeps it through a re-render or redraw that is running or failed, so its
 * share link and download stay. One without a video that failed or was
 * never made reopens on its template page to be made, as the same project.
 * A template that is no longer live can't be reopened, and its title is
 * unknown here.
 */
export function VideoCard({
  project,
  template,
  label,
}: {
  project: Project;
  template: Template | undefined;
  label: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { status } = project;
  const hasVideo = project.posterUrl !== null;
  const title = template?.title ?? t("myVideos.untitled");
  const when = timeAgo(project.createdAt, i18n.language);
  const canMake = !hasVideo && status !== projectStatusSchema.enum.rendering;

  const picture = (
    <Picture dim={status === projectStatusSchema.enum.draft}>
      {project.posterUrl ? <img src={project.posterUrl} alt="" loading="lazy" /> : <Silhouette />}
      {status === projectStatusSchema.enum.rendering && (
        <Making>
          <CircularProgress size={32} color="inherit" />
          <span>{t("myVideos.making")}</span>
        </Making>
      )}
    </Picture>
  );

  return (
    <Card>
      {hasVideo ? (
        <Link to={videoPath(project._id)} tabIndex={-1} aria-hidden="true">
          {picture}
        </Link>
      ) : (
        picture
      )}
      <div>
        <Title>{hasVideo ? <Link to={videoPath(project._id)}>{title}</Link> : title}</Title>
        <Meta>{label ? t("myVideos.with", { label, when }) : when}</Meta>
      </div>
      <Status status={status}>
        <StatusMark mark={MARKS[status]} />
        {t(`myVideos.status.${status}`)}
      </Status>
      {status !== projectStatusSchema.enum.complete &&
        status !== projectStatusSchema.enum.draft && (
          <Typography variant="body2" color="text.secondary">
            {t(noteKey(project, hasVideo))}
          </Typography>
        )}
      {hasVideo && (
        <Actions>
          <Button
            variant="contained"
            color="inherit"
            size="small"
            onClick={() => copyShareLink(project.shareSlug)}
          >
            {t("myVideos.copy")}
          </Button>
          <IconButton
            component="a"
            href={downloadHref(project._id)}
            aria-label={t("myVideos.download", { title })}
            size="small"
            sx={{ border: 1, borderColor: "divider" }}
          >
            <DownloadIcon />
          </IconButton>
        </Actions>
      )}
      {canMake && template && (
        <Button
          component={Link}
          to={templatePath(template.slug, project._id)}
          variant="outlined"
          size="small"
          sx={{ alignSelf: "flex-start" }}
        >
          {t(status === projectStatusSchema.enum.failed ? "myVideos.tryAgain" : "myVideos.finish")}
        </Button>
      )}
    </Card>
  );
}

/** A failure with a video kept is a re-render or redraw that didn't land; the video is as it was. */
function noteKey(project: Project, hasVideo: boolean) {
  if (project.status === projectStatusSchema.enum.rendering) return "myVideos.note.rendering";
  if (hasVideo) return "myVideos.note.kept";
  return project.failureCode === failureCodeSchema.enum.nsfw
    ? "myVideos.note.turnedDown"
    : "myVideos.note.failed";
}

function DownloadIcon() {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10" />
    </svg>
  );
}
