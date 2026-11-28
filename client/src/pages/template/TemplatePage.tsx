import { Alert, CircularProgress } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { useTemplate } from "../../api/templates";
import { AppHeader } from "../../common/AppHeader/AppHeader";
import { errorKey } from "../../common/errorKey";
import { paths } from "../../common/paths";
import { MakeVideo } from "./components/MakeVideo/MakeVideo";
import { Back, Main } from "./TemplatePage.style";

/**
 * The template's sample, its title, and the form that makes the user's own.
 * The form is keyed by template, so its draft never carries to another one.
 * A failed background refetch keeps the page it already has.
 */
export function TemplatePage() {
  const { t } = useTranslation();
  const { slug = "" } = useParams();
  const template = useTemplate(slug);

  return (
    <>
      <AppHeader />
      <Main>
        <Back to={paths.home}>{t("makeVideo.back")}</Back>
        {template.isPending && <CircularProgress />}
        {template.error && !template.data && (
          <Alert severity="error">{t(errorKey(template.error))}</Alert>
        )}
        {template.data && <MakeVideo key={template.data._id} template={template.data} />}
      </Main>
    </>
  );
}
