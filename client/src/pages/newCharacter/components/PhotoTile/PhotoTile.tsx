import { CircularProgress } from "@mui/material";
import { useTranslation } from "react-i18next";
import { type Photo, photoStateSchema } from "../../usePhotos";
import { Badge, Remove, Tile } from "./PhotoTile.style";

const CHECK = "M2.5 6.3l2.3 2.2 4.7-5";
const CROSS = "M3 3l6 6M9 3l-6 6";

/** A 12px stroke mark in the text colour. */
function Mark({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

/** One picked photo and where its upload and checks stand. Removable once it has an asset or failed. */
export function PhotoTile({
  photo,
  n,
  onRemove,
}: {
  photo: Photo;
  n: number;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { state } = photo;
  const removable = state !== photoStateSchema.enum.checking || photo.assetId !== null;

  return (
    <Tile state={state}>
      <img src={photo.previewUrl} alt={t("newCharacter.photo", { n })} />
      {removable && (
        <Remove type="button" aria-label={t("newCharacter.remove", { n })} onClick={onRemove}>
          <span>
            <Mark d={CROSS} />
          </span>
        </Remove>
      )}
      <Badge state={state}>
        {state === photoStateSchema.enum.checking && <CircularProgress size={10} color="inherit" />}
        {state === photoStateSchema.enum.usable && <Mark d={CHECK} />}
        {state !== photoStateSchema.enum.checking && state !== photoStateSchema.enum.usable && (
          <Mark d={CROSS} />
        )}
        {t(`newCharacter.state.${state}`)}
      </Badge>
    </Tile>
  );
}
