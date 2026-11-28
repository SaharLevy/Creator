import { useTranslation } from "react-i18next";
import { Group, Panel, Private, Tip } from "./PhotoTips.style";

const GOOD = [
  "newCharacter.tips.good1",
  "newCharacter.tips.good2",
  "newCharacter.tips.good3",
] as const;
const SKIP = [
  "newCharacter.tips.skip1",
  "newCharacter.tips.skip2",
  "newCharacter.tips.skip3",
] as const;

/** Beside the form: which photos make a good sheet, which to leave out. */
export function PhotoTips() {
  const { t } = useTranslation();

  return (
    <Panel aria-label={t("newCharacter.tips.label")}>
      <Group>
        <h2>{t("newCharacter.tips.good")}</h2>
        <ul>
          {GOOD.map((key) => (
            <Tip key={key} good>
              {t(key)}
            </Tip>
          ))}
        </ul>
      </Group>
      <Group>
        <h2>{t("newCharacter.tips.skip")}</h2>
        <ul>
          {SKIP.map((key) => (
            <Tip key={key}>{t(key)}</Tip>
          ))}
        </ul>
      </Group>
      <Private>{t("newCharacter.tips.private")}</Private>
    </Panel>
  );
}
