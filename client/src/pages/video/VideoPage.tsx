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
import { EditVideo } from "./components/EditVideo/EditVideo";
import { Player } from "./components/Player/Player";
import {
  Columns,
  Main,
  Making,
  Meta,
  Screen,
  Send,
  ShareRow,
  Side,
  Title,
  Watch,
} from "./VideoPage.style";

/**
 * One finished video: watch it, send its link, download it. While a change
 * to it is being made the player and the download give way, because the
 * new file replaces the old one under the same name and a reader halfway
 * through would get a mix of both. The player is keyed by `updatedAt`, so
 * the new video loads on its own once the change lands. A first render
 * still running turns into the player when it finishes; a project with no
 * video and nothing running is made on its template page, from My videos.
 * Its words and look are changed below the link, while it has text drawn on
 * top and its template is live at the version it was made from: the server
 * checks answers against that version's fields, and which ones are painted
 * in decides the price.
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
  const changing = project.status === projectStatusSchema.enum.rendering;
  if (!project.videoUrl && changing) {
    return (
      <Page>
        <Alert severity="info" role="status">
          {t("video.firstMaking")}
        </Alert>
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

  const template = templates.data?.find((tpl) => tpl._id === project.templateId);
  const title = template?.title ?? t("myVideos.untitled");
  const label = characters.data?.find((c) => c._id === project.characterIds[0])?.label;
  const when = timeAgo(project.createdAt, i18n.language);
  const shareUrl = shareHref(project.shareSlug);

  return (
    <Page>
      <Columns>
        <Watch aria-label={t("video.yours")}>
          <Screen>
            {changing ? (
              <>
                {project.posterUrl && <img src={project.posterUrl} alt="" />}
                <Making role="status">
                  <CircularProgress size={32} color="inherit" />
                  <span>{t("video.changing")}</span>
                </Making>
              </>
            ) : (
              <Player
                key={`${project._id}:${project.updatedAt}`}
                src={project.videoUrl}
                poster={project.posterUrl}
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

        <Side>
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
              <Button
                variant="outlined"
                color="inherit"
                component="a"
                href={downloadHref(id)}
                disabled={changing}
              >
                {t("video.download")}
              </Button>
            </ShareRow>
            <Typography variant="body2" color="text.secondary">
              {t("video.shareNote")}
            </Typography>
          </Send>
          {template && template.version === project.templateVersion && project.overlayConfig && (
            <EditVideo
              key={`${project._id}:${project.updatedAt}`}
              project={project}
              template={template}
              overlayConfig={project.overlayConfig}
              disabled={changing}
            />
          )}
        </Side>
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
