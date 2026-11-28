import { objectIdString, projectStatusSchema } from "@creator/shared";
import { Alert, Button, CircularProgress, TextField, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { useCharacters } from "../../api/characters";
import { downloadHref, shareHref, useVideo } from "../../api/projects";
import { useLiveTemplates } from "../../api/templates";
import { AppHeader } from "../../common/AppHeader/AppHeader";
import { BackLink } from "../../common/BackLink/BackLink.style";
import { copyShareLink } from "../../common/copyShareLink";
import { errorKey } from "../../common/errorKey";
import { paths } from "../../common/paths";
import { timeAgo } from "../../common/timeAgo";
import {
  Columns,
  Main,
  Making,
  Meta,
  Screen,
  Send,
  ShareRow,
  Title,
  Watch,
} from "./VideoPage.style";

/**
 * One finished video: watch it, send its link, download it. While a change
 * to it is being made the player gives way to the poster, because the new
 * file replaces the old one under the same name and a player halfway
 * through would read a mix of both. The player is keyed by its URL, so the
 * new video loads on its own once the change lands. A project with no
 * video yet is made on its template page, reached from My videos.
 */
export function VideoPage() {
  const { t, i18n } = useTranslation();
  const id = objectIdString.safeParse(useParams().id).data ?? null;
  const video = useVideo(id);
  const templates = useLiveTemplates();
  const characters = useCharacters();
  const project = video.data;

  if (id === null || (video.error && !project)) {
    return (
      <Page>
        <Alert severity="error">{t(video.error ? errorKey(video.error) : "video.notFound")}</Alert>
      </Page>
    );
  }
  if (!project) {
    return (
      <Page>
        <CircularProgress />
      </Page>
    );
  }
  if (!project.videoUrl) {
    return (
      <Page>
        <Alert
          severity="info"
          action={
            <Button component={Link} to={paths.myVideos} color="inherit" size="small">
              {t("makeVideo.myVideos")}
            </Button>
          }
        >
          {t("video.notMade")}
        </Alert>
      </Page>
    );
  }

  const title =
    templates.data?.find((tpl) => tpl._id === project.templateId)?.title ?? t("myVideos.untitled");
  const label = characters.data?.find((c) => c._id === project.characterIds[0])?.label;
  const when = timeAgo(project.createdAt, i18n.language);
  const changing = project.status === projectStatusSchema.enum.rendering;
  const shareUrl = shareHref(project.shareSlug);

  return (
    <Page>
      <Columns>
        <Watch aria-label={t("video.yours")}>
          <Screen>
            {changing ? (
              <>
                {project.posterUrl && <img src={project.posterUrl} alt="" />}
                <Making>
                  <CircularProgress size={32} color="inherit" />
                  <span>{t("video.changing")}</span>
                </Making>
              </>
            ) : (
              // biome-ignore lint/a11y/useMediaCaption: a render has no caption file to offer yet
              <video
                key={project.videoUrl}
                src={project.videoUrl}
                poster={project.posterUrl ?? undefined}
                controls
                playsInline
                preload="metadata"
              />
            )}
          </Screen>
          <Title variant="h1">{title}</Title>
          <Meta>{label ? t("myVideos.with", { label, when }) : when}</Meta>
          {project.status === projectStatusSchema.enum.failed && (
            <Typography variant="body2" color="text.secondary">
              {t("myVideos.note.kept")}
            </Typography>
          )}
        </Watch>

        <Send aria-labelledby="send-title">
          <h2 id="send-title">{t("video.send")}</h2>
          <ShareRow>
            <TextField
              value={shareUrl}
              onFocus={(event) => event.target.select()}
              slotProps={{ htmlInput: { readOnly: true, "aria-label": t("video.shareLink") } }}
            />
            <Button variant="contained" onClick={() => copyShareLink(project.shareSlug)}>
              {t("video.copy")}
            </Button>
            <Button variant="outlined" color="inherit" component="a" href={downloadHref(id)}>
              {t("video.download")}
            </Button>
          </ShareRow>
          <Typography variant="body2" color="text.secondary">
            {t("video.shareNote")}
          </Typography>
        </Send>
      </Columns>
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <>
      <AppHeader />
      <Main>
        <BackLink to={paths.myVideos}>{t("video.back")}</BackLink>
        {children}
      </Main>
    </>
  );
}
