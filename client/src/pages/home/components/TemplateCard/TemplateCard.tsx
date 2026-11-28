import type { Template } from "@creator/shared";
import { Typography } from "@mui/material";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { templatePath } from "../../../../common/paths";
import { Card, Length, Poster, Preview, PreviewBody } from "./TemplateCard.style";

/** A pointer only passing over a card doesn't start its video. */
const PREVIEW_DELAY_MS = 300;

/**
 * A template's poster in a row. Resting on it opens a larger panel that
 * plays the muted, watermarked preview. The video mounts only then, so a
 * row of cards downloads posters, not clips. The panel repeats what the
 * card says, so screen readers skip it. The card links to the template's page.
 */
export function TemplateCard({ template }: { template: Template }) {
  const { t } = useTranslation();
  const [previewing, setPreviewing] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** Mouse only: a tap on a phone fires a fake hover that would autoplay the clip. */
  function startPreview(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPreviewing(true), PREVIEW_DELAY_MS);
  }

  function stopPreview() {
    window.clearTimeout(timer.current);
    setPreviewing(false);
  }

  const meta = t("template.meta", {
    seconds: template.durationSeconds,
    count: template.costCredits,
  });

  return (
    <Card
      to={templatePath(template.slug)}
      onPointerEnter={startPreview}
      onPointerLeave={stopPreview}
    >
      <Poster>
        <img src={template.posterUrl} alt="" loading="lazy" />
        <Length>{t("template.seconds", { count: template.durationSeconds })}</Length>
      </Poster>
      <Typography sx={{ fontWeight: 600 }}>{template.title}</Typography>
      <Typography variant="body2" color="text.secondary">
        {t("template.credits", { count: template.costCredits })}
      </Typography>
      {previewing && (
        <Preview aria-hidden="true">
          <video
            src={template.previewUrl}
            poster={template.posterUrl}
            autoPlay
            muted
            loop
            playsInline
          />
          <PreviewBody>
            <Typography variant="h4" component="span">
              {template.title}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {meta}
            </Typography>
          </PreviewBody>
        </Preview>
      )}
    </Card>
  );
}
