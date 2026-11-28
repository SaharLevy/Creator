import { type Character, characterStatusSchema, type ObjectIdString } from "@creator/shared";
import { useTranslation } from "react-i18next";
import { paths } from "../../../../common/paths";
import { Silhouette } from "../../../../common/Silhouette/Silhouette";
import { Face, Grid, NewTile, Note, Option } from "./CharacterPicker.style";

/**
 * One radio per character. Only a ready one can go in a video; the rest
 * show where their sheet stands, so a pending one reads as "soon" rather
 * than missing. Ready ones come first.
 */
export function CharacterPicker({
  characters,
  picked,
  disabled,
  onPick,
}: {
  characters: Character[];
  picked: ObjectIdString | null;
  disabled: boolean;
  onPick: (id: ObjectIdString) => void;
}) {
  const { t } = useTranslation();
  const isReady = (c: Character) => c.status === characterStatusSchema.enum.ready;
  const sorted = [...characters.filter(isReady), ...characters.filter((c) => !isReady(c))];

  return (
    <Grid role="radiogroup" aria-label={t("makeVideo.who")}>
      {sorted.map((character) => {
        const ready = character.status === characterStatusSchema.enum.ready;
        const checked = picked === character._id;
        return (
          <Option key={character._id} data-checked={checked} data-ready={ready}>
            <input
              type="radio"
              name="character"
              checked={checked}
              disabled={!ready || disabled}
              onChange={() => onPick(character._id)}
            />
            <Face>
              {character.faceUrl ? (
                <img
                  src={character.faceUrl}
                  alt={t("characters.photo", { label: character.label })}
                  loading="lazy"
                />
              ) : (
                <Silhouette />
              )}
            </Face>
            <strong>{character.label}</strong>
            <Note data-status={character.status}>
              {t(`characters.status.${character.status}`, { count: character.assetIds.length })}
            </Note>
          </Option>
        );
      })}
      <NewTile to={paths.newCharacter}>
        <span aria-hidden="true">+</span>
        {t("characters.new")}
      </NewTile>
    </Grid>
  );
}
