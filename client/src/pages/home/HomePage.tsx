import { type Occasion, occasionSchema, type Template } from "@creator/shared";
import { Alert, CircularProgress, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useFeaturedTemplate, useLiveTemplates } from "../../api/templates";
import { AppHeader } from "../../common/AppHeader/AppHeader";
import { errorKey } from "../../common/errorKey";
import { HeroBanner } from "./components/HeroBanner/HeroBanner";
import { OccasionRow } from "./components/OccasionRow/OccasionRow";
import { Main, Notice } from "./HomePage.style";

/**
 * The gallery: the hand-picked hero, then one row per occasion. If the
 * hero fails to load, the page shows the rows without it. The rows are
 * what the page is for.
 */
export function HomePage() {
  const { t } = useTranslation();
  const featured = useFeaturedTemplate();
  const templates = useLiveTemplates();

  return (
    <>
      <AppHeader />
      <Main>
        {featured.data && <HeroBanner template={featured.data} />}
        {templates.isPending && (
          <Notice>
            <CircularProgress />
          </Notice>
        )}
        {templates.error && (
          <Notice>
            <Alert severity="error">{t(errorKey(templates.error))}</Alert>
          </Notice>
        )}
        {templates.data?.length === 0 && (
          <Notice>
            <Typography color="text.secondary">{t("home.empty")}</Typography>
          </Notice>
        )}
        {templates.data &&
          byOccasion(templates.data).map(([occasion, list]) => (
            <OccasionRow key={occasion} title={t(`occasions.${occasion}`)} templates={list} />
          ))}
      </Main>
    </>
  );
}

/**
 * One row per occasion, in the enum's order, skipping empty ones. A
 * template made for two occasions appears in both rows.
 */
function byOccasion(templates: Template[]): Array<[Occasion, Template[]]> {
  return occasionSchema.options
    .map((occasion): [Occasion, Template[]] => [
      occasion,
      templates.filter((template) => template.occasions.includes(occasion)),
    ])
    .filter(([, list]) => list.length > 0);
}
