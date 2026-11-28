import { Alert, Button, CircularProgress, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useCharacters } from "../../api/characters";
import { useProjects } from "../../api/projects";
import { useLiveTemplates } from "../../api/templates";
import { AppHeader } from "../../common/AppHeader/AppHeader";
import { errorKey } from "../../common/errorKey";
import { paths } from "../../common/paths";
import { VideoCard } from "./components/VideoCard/VideoCard";
import { Empty, Grid, Intro, Main, Notice, Title } from "./MyVideosPage.style";

/**
 * Every video the user has made or started, newest first. Each card's
 * template title and character name come from the lists the gallery and the
 * Characters page already fetch; a card waits for neither, and shows less
 * until they arrive or for a template that is no longer live.
 */
export function MyVideosPage() {
  const { t } = useTranslation();
  const projects = useProjects();
  const templates = useLiveTemplates();
  const characters = useCharacters();

  return (
    <>
      <AppHeader />
      <Main>
        <Intro>
          <Title variant="h1">{t("myVideos.title")}</Title>
          <Typography color="text.secondary">{t("myVideos.intro")}</Typography>
        </Intro>
        {projects.isPending && (
          <Notice>
            <CircularProgress />
          </Notice>
        )}
        {projects.error && !projects.data && (
          <Notice>
            <Alert severity="error">{t(errorKey(projects.error))}</Alert>
          </Notice>
        )}
        {projects.data?.length === 0 && (
          <Empty>
            <Typography variant="h5" component="h2" sx={{ fontWeight: 600 }}>
              {t("myVideos.empty.title")}
            </Typography>
            <Typography color="text.secondary">{t("myVideos.empty.body")}</Typography>
            <Button component={Link} to={paths.home} variant="contained" size="large">
              {t("myVideos.empty.cta")}
            </Button>
          </Empty>
        )}
        {projects.data && projects.data.length > 0 && (
          <Grid>
            {projects.data.map((project) => (
              <VideoCard
                key={project._id}
                project={project}
                template={templates.data?.find((tpl) => tpl._id === project.templateId)}
                label={characters.data?.find((c) => c._id === project.characterIds[0])?.label}
              />
            ))}
          </Grid>
        )}
      </Main>
    </>
  );
}
