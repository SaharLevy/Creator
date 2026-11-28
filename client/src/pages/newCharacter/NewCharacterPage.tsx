import {
  characterConsent,
  createCharacterBodySchema,
  MAX_PHOTOS,
  MIN_USABLE_PHOTOS,
  SHEET_COST_CREDITS,
  uploadUrlBodySchema,
} from "@creator/shared";
import { Alert, Button, Checkbox, CircularProgress, TextField, Typography } from "@mui/material";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  canChoosePhotos,
  useCharacters,
  useCreateCharacter,
  useRegenerateSheet,
} from "../../api/characters";
import { AppHeader } from "../../common/AppHeader/AppHeader";
import { ApiError } from "../../common/api";
import { errorKey } from "../../common/errorKey";
import { paths } from "../../common/paths";
import { showError } from "../../common/Toaster/showError";
import { PhotoTile } from "./components/PhotoTile/PhotoTile";
import { PhotoTips } from "./components/PhotoTips/PhotoTips";
import {
  AddTile,
  Back,
  Columns,
  Consent,
  Form,
  Main,
  PhotoGrid,
  PhotosHead,
  Submit,
  Title,
} from "./NewCharacterPage.style";
import { usePhotos } from "./usePhotos";

/**
 * Whether the server answered with a refusal (4xx), which charges nothing.
 * Anything else (no response, a 5xx, a body that failed its schema) may
 * have come after the charge, so the page goes to the list, where a
 * character that was made shows, instead of inviting a second paid submit.
 * For a new character it says so, rather than the generic "try again":
 * a create that went through is not refused the second time, and charges.
 * A failed regenerate is safe to retry, so it keeps the generic toast.
 */
function refused(error: Error): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

const uploadAccept = uploadUrlBodySchema.shape.contentType.options.join(",");

/**
 * Name, photos and consent, then one paid sheet. With `?replace=<id>` it is
 * the way out of a turned-down first sheet: the same form without the name,
 * and the photos go to that character as `newPhotos`. Either way the user
 * lands back on the list, where the new card polls until ready. The
 * consent wording comes from shared, not `en.json`: the server stores that
 * exact text. The character is looked up in the list, which holds the
 * newest 100; an older one reads as not found.
 */
export function NewCharacterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const replaceId = params.get("replace");
  const characters = useCharacters();
  const create = useCreateCharacter();
  const regenerate = useRegenerateSheet();
  const { photos, refusal, usableIds, checking, add, remove } = usePhotos();
  const [label, setLabel] = useState("");
  const [consented, setConsented] = useState(false);

  const found = replaceId === null ? null : characters.data?.find((c) => c._id === replaceId);
  const replacing = found && canChoosePhotos(found) ? found : null;
  const mutation = replaceId === null ? create : regenerate;
  const canSubmit =
    usableIds.length >= MIN_USABLE_PHOTOS &&
    !checking &&
    consented &&
    (replaceId !== null || label.trim().length > 0) &&
    !mutation.isPending;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    const newPhotos = { assetIds: usableIds, consentVersion: characterConsent.version };
    const toList = () => navigate(paths.characters);
    if (replacing) {
      regenerate.mutate(
        { id: replacing._id, newPhotos },
        {
          onSuccess: toList,
          onError: (error) => {
            if (!refused(error)) toList();
          },
        }
      );
      return;
    }
    create.mutate(
      { label: label.trim(), ...newPhotos },
      {
        onSuccess: toList,
        onError: (error) => {
          if (refused(error)) {
            showError(error);
            return;
          }
          toast(t("newCharacter.unconfirmed"), {
            id: "character-unconfirmed",
            duration: Number.POSITIVE_INFINITY,
          });
          toList();
        },
      }
    );
  }

  return (
    <>
      <AppHeader />
      <Main>
        <Back to={paths.characters}>{t("newCharacter.back")}</Back>
        <Title variant="h1">
          {replaceId === null ? t("newCharacter.title") : t("newCharacter.replaceTitle")}
        </Title>
        {replaceId !== null && characters.isPending && <CircularProgress />}
        {replaceId !== null && characters.error && (
          <Alert severity="error">{t(errorKey(characters.error))}</Alert>
        )}
        {replaceId !== null && characters.isSuccess && !found && (
          <Alert severity="error">{t("errors.character_not_found")}</Alert>
        )}
        {found && !replacing && <Alert severity="info">{t("newCharacter.cannotReplace")}</Alert>}
        {(replaceId === null || replacing) && (
          <Columns>
            <Form noValidate onSubmit={handleSubmit}>
              {replacing ? (
                <Typography color="text.secondary">
                  {t("newCharacter.replaceIntro", { label: replacing.label })}
                </Typography>
              ) : (
                <TextField
                  label={t("newCharacter.name")}
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  helperText={t("newCharacter.nameHint")}
                  slotProps={{
                    htmlInput: { maxLength: createCharacterBodySchema.shape.label.maxLength },
                  }}
                  sx={{ maxWidth: 420 }}
                />
              )}

              <fieldset>
                <legend>{t("newCharacter.photos")}</legend>
                <PhotosHead>
                  <span>
                    {t("newCharacter.photosHint", { min: MIN_USABLE_PHOTOS, max: MAX_PHOTOS })}
                  </span>
                  <strong data-enough={usableIds.length >= MIN_USABLE_PHOTOS}>
                    {t("newCharacter.usable", { usable: usableIds.length, min: MIN_USABLE_PHOTOS })}
                  </strong>
                </PhotosHead>
                <PhotoGrid>
                  {photos.map((photo, i) => (
                    <PhotoTile
                      key={photo.key}
                      photo={photo}
                      n={i + 1}
                      onRemove={mutation.isPending ? undefined : () => remove(photo)}
                    />
                  ))}
                  {photos.length < MAX_PHOTOS && !mutation.isPending && (
                    <AddTile>
                      <span aria-hidden="true">+</span>
                      {t("newCharacter.add")}
                      <input
                        type="file"
                        accept={uploadAccept}
                        multiple
                        onChange={(event) => {
                          add(Array.from(event.target.files ?? []));
                          event.target.value = "";
                        }}
                      />
                    </AddTile>
                  )}
                </PhotoGrid>
                {refusal && (
                  <Typography variant="body2" color="error">
                    {t(`newCharacter.refusal.${refusal}`, { max: MAX_PHOTOS })}
                  </Typography>
                )}
                <Typography variant="body2" color="text.secondary">
                  {t("newCharacter.checked")}
                </Typography>
              </fieldset>

              <Consent>
                <Checkbox
                  id="character-consent"
                  checked={consented}
                  onChange={(event) => setConsented(event.target.checked)}
                />
                <label htmlFor="character-consent">{characterConsent.wording}</label>
              </Consent>

              <Submit>
                <Button
                  type="submit"
                  variant="contained"
                  size="large"
                  disabled={!canSubmit}
                  loading={mutation.isPending}
                >
                  {t(replacing ? "newCharacter.replaceSubmit" : "newCharacter.submit", {
                    count: SHEET_COST_CREDITS,
                  })}
                </Button>
                <Typography variant="body2" color="text.secondary">
                  {t("newCharacter.time")}
                </Typography>
              </Submit>
            </Form>
            <PhotoTips />
          </Columns>
        )}
      </Main>
    </>
  );
}
