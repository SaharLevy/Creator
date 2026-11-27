import { Button, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { paths } from "../../../../common/paths";
import { Action, Panel, Pitch, Step, StepNumber, Steps } from "./NoCharacters.style";

const STEPS = [
  ["characters.empty.step1", "characters.empty.step1Hint"],
  ["characters.empty.step2", "characters.empty.step2Hint"],
  ["characters.empty.step3", "characters.empty.step3Hint"],
] as const;

/**
 * What the page shows before the first character: why to make one, and
 * the three steps it takes. The order is the real order of the work.
 */
export function NoCharacters() {
  const { t } = useTranslation();

  return (
    <Panel>
      <Pitch>
        <Typography variant="h2" sx={{ fontSize: "clamp(36px, 4vw, 52px)", lineHeight: 1 }}>
          {t("characters.empty.title")}
        </Typography>
        <Typography sx={{ fontSize: 17, lineHeight: 1.6 }}>{t("characters.empty.body")}</Typography>
        <Action>
          <Button component={Link} to={paths.newCharacter} variant="contained" size="large">
            {t("characters.empty.cta")}
          </Button>
          <Typography variant="body2" color="text.secondary">
            {t("characters.empty.time")}
          </Typography>
        </Action>
        <Typography variant="body2" color="text.secondary">
          {t("characters.empty.others")}
        </Typography>
      </Pitch>
      <Steps aria-label={t("characters.empty.steps")}>
        {STEPS.map(([title, hint], index) => (
          <Step key={title}>
            <StepNumber aria-hidden="true">{index + 1}</StepNumber>
            <div>
              <Typography sx={{ fontWeight: 600 }}>{t(title)}</Typography>
              <Typography variant="body2" color="text.secondary">
                {t(hint)}
              </Typography>
            </div>
          </Step>
        ))}
      </Steps>
    </Panel>
  );
}
