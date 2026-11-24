import type { Template } from "@creator/shared";
import { Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { Art, Banner, Copy, Eyebrow, Scrim } from "./HeroBanner.style";

/**
 * The featured template, full width. Wide screens get the 16:9 key art;
 * phones get the 9:16 poster, as Netflix does. The title is text over a
 * scrim, never baked into the image, so it stays sharp and translatable.
 */
export function HeroBanner({ template }: { template: Template }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [occasion] = template.occasions;

  return (
    <Banner>
      <Art>
        {template.heroImageUrl && (
          <source
            media={`(min-width: ${theme.breakpoints.values.sm}px)`}
            srcSet={template.heroImageUrl}
          />
        )}
        <img src={template.posterUrl} alt="" />
      </Art>
      <Scrim />
      <Copy>
        {occasion && (
          <Eyebrow>{t("hero.eyebrow", { occasion: t(`occasions.${occasion}`) })}</Eyebrow>
        )}
        <Typography variant="h1">{template.title}</Typography>
        <Typography color="text.secondary">
          {t("template.meta", { seconds: template.durationSeconds, count: template.costCredits })}
        </Typography>
      </Copy>
    </Banner>
  );
}
