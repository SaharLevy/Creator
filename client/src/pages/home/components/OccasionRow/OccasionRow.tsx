import type { Template } from "@creator/shared";
import { Typography } from "@mui/material";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { TemplateCard } from "../TemplateCard/TemplateCard";
import { Arrow, Heading, Row, Scroller, Section } from "./OccasionRow.style";

type OccasionRowProps = { title: string; templates: Template[] };

/**
 * One occasion's templates in a sideways row. The arrows page by the
 * row's visible width; touch screens swipe and get no arrows. The mockup's
 * endless loop is left out until there are enough templates to loop.
 */
export function OccasionRow({ title, templates }: OccasionRowProps) {
  const { t } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const headingId = useId();

  /** One page is the cards' width: the row minus its side gutters, plus one gap. */
  function page(direction: 1 | -1) {
    const row = scroller.current;
    if (!row) return;
    const style = getComputedStyle(row);
    const cards =
      row.clientWidth -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight) +
      parseFloat(style.columnGap);
    row.scrollBy({ left: direction * cards, behavior: "smooth" });
  }

  return (
    <Section aria-labelledby={headingId}>
      <Heading>
        <Typography variant="h4" component="h2" id={headingId}>
          {title}
        </Typography>
      </Heading>
      <Row>
        <Arrow side="left" aria-label={t("home.previous", { row: title })} onClick={() => page(-1)}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Arrow>
        <Scroller ref={scroller}>
          {templates.map((template) => (
            <TemplateCard key={template._id} template={template} />
          ))}
        </Scroller>
        <Arrow side="right" aria-label={t("home.next", { row: title })} onClick={() => page(1)}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </Arrow>
      </Row>
    </Section>
  );
}
