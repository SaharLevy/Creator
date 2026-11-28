import { objectIdString, type Project, projectStatusSchema, type Template } from "@creator/shared";
import { Alert, Button, CircularProgress } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router";
import { useProject } from "../../api/projects";
import { useTemplate } from "../../api/templates";
import { AppHeader } from "../../common/AppHeader/AppHeader";
import { BackLink } from "../../common/BackLink/BackLink.style";
import { errorKey } from "../../common/errorKey";
import { paths } from "../../common/paths";
import { MakeVideo } from "./components/MakeVideo/MakeVideo";
import { Main } from "./TemplatePage.style";

/**
 * The template's sample, its title, and the form that makes the user's own.
 * The form is keyed by template and reopened project, so its draft never
 * carries to another one. A failed background refetch keeps the page it
 * already has.
 *
 * `?project=<id>` reopens a project from My videos, a draft or a failed
 * first render, so making it renders that project instead of a new one. The
 * form takes it once, when it mounts: the project turning `rendering` later
 * must not reset a form that is showing its progress. A project that can't
 * be reopened here, or can't be read, gets a note pointing back to My
 * videos instead of the form: an empty form would invite paying for a
 * second project when the user meant to retry the first.
 */
export function TemplatePage() {
  const { t } = useTranslation();
  const { slug = "" } = useParams();
  const [search] = useSearchParams();
  const template = useTemplate(slug);
  const projectId = objectIdString.safeParse(search.get("project")).data ?? null;
  const project = useProject(projectId);
  const waiting = project.isLoading;
  const resume =
    template.data && project.data && canResume(project.data, template.data) ? project.data : null;
  const cannotResume = projectId !== null && !waiting && template.data && !resume;

  return (
    <>
      <AppHeader />
      <Main>
        <BackLink to={paths.home}>{t("makeVideo.back")}</BackLink>
        {(template.isPending || waiting) && <CircularProgress />}
        {template.error && !template.data && (
          <Alert severity="error">{t(errorKey(template.error))}</Alert>
        )}
        {cannotResume && (
          <Alert
            severity="info"
            action={
              <Button component={Link} to={paths.myVideos} color="inherit" size="small">
                {t("makeVideo.myVideos")}
              </Button>
            }
          >
            {t("makeVideo.cannotResume")}
          </Alert>
        )}
        {template.data && !waiting && !cannotResume && (
          <MakeVideo
            key={`${template.data._id}:${projectId ?? ""}`}
            template={template.data}
            resume={resume}
          />
        )}
      </Main>
    </>
  );
}

/** Nothing baked in yet and nothing running: a project with a video is edited on its own page. */
function canResume(project: Project, template: Template): boolean {
  return (
    project.templateId === template._id &&
    project.posterUrl === null &&
    (project.status === projectStatusSchema.enum.draft ||
      project.status === projectStatusSchema.enum.failed)
  );
}
