import { type Character, characterStatusSchema, SHEET_COST_CREDITS } from "@creator/shared";
import { Button, CircularProgress, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useRegenerateSheet } from "../../../../api/characters";
import { errorKey } from "../../../../common/errorKey";
import { paths } from "../../../../common/paths";
import { Silhouette } from "../Silhouette/Silhouette";
import { StatusIcon } from "../StatusIcon/StatusIcon";
import { Card, Label, Making, Picture, Status } from "./CharacterCard.style";

/**
 * One character: its sheet's face, its name and where its sheet stands.
 * A turned-down character is fixed with other photos, a failed one by
 * trying again; both had their credits refunded by the server.
 */
export function CharacterCard({ character }: { character: Character }) {
  const { t } = useTranslation();
  const regenerate = useRegenerateSheet();
  const { status } = character;
  const pending = status === characterStatusSchema.enum.pending;

  return (
    <Card>
      <Picture>
        {character.faceUrl && (
          <img
            src={character.faceUrl}
            alt={t("characters.photo", { label: character.label })}
            loading="lazy"
          />
        )}
        {!character.faceUrl && !pending && <Silhouette />}
        {pending && (
          <Making>
            <CircularProgress size={32} color="inherit" />
            <span>{t("characters.making")}</span>
          </Making>
        )}
      </Picture>
      <Label>{character.label}</Label>
      <Status status={status}>
        <StatusIcon status={status} />
        {t(`characters.status.${status}`, { count: character.assetIds.length })}
      </Status>
      {status !== characterStatusSchema.enum.ready && (
        <Typography variant="body2" color="text.secondary">
          {t(`characters.note.${status}`)}
        </Typography>
      )}
      {status === characterStatusSchema.enum.rejected && (
        <Button
          component={Link}
          to={`${paths.newCharacter}?replace=${character._id}`}
          variant="outlined"
          size="small"
          sx={{ alignSelf: "flex-start" }}
        >
          {t("characters.choosePhotos")}
        </Button>
      )}
      {status === characterStatusSchema.enum.failed && (
        <Button
          variant="outlined"
          size="small"
          loading={regenerate.isPending}
          onClick={() => regenerate.mutate(character._id)}
          sx={{ alignSelf: "flex-start" }}
        >
          {t("characters.tryAgain", { count: SHEET_COST_CREDITS })}
        </Button>
      )}
      {regenerate.error && (
        <Typography variant="body2" color="error">
          {t(errorKey(regenerate.error))}
        </Typography>
      )}
    </Card>
  );
}
