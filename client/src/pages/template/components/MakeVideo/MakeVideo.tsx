import {
  characterStatusSchema,
  type FieldValues,
  fieldInputTypeSchema,
  fieldKindSchema,
  type ObjectIdString,
  type Project,
  type Template,
} from "@creator/shared";
import { Alert, Button, CircularProgress, TextField, Typography } from "@mui/material";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useCharacters } from "../../../../api/characters";
import { useMe } from "../../../../api/users";
import { errorKey } from "../../../../common/errorKey";
import { paths } from "../../../../common/paths";
import { useMakeVideo } from "../../useMakeVideo";
import { CharacterPicker } from "../CharacterPicker/CharacterPicker";
import { MakingDialog } from "../MakingDialog/MakingDialog";
import {
  Columns,
  Field,
  FieldHead,
  Form,
  Legend,
  Meta,
  NoCharacters,
  Preview,
  Submit,
  Title,
} from "./MakeVideo.style";

/**
 * Pick one ready character, fill the template's fields, pay. The first
 * ready character is picked until the user picks another; a picked one
 * that stops being ready leaves nothing picked rather than switching to
 * someone else. Once a render starts the button gives way to its
 * progress, so a closed dialog never invites a second paid click. An
 * optional field left empty is left out, not sent as "". A `resume`
 * project starts the form with its character and answers.
 */
export function MakeVideo({ template, resume }: { template: Template; resume: Project | null }) {
  const { t } = useTranslation();
  const characters = useCharacters();
  const me = useMe();
  const make = useMakeVideo(template._id, resume);
  const [chosen, setChosen] = useState<ObjectIdString | null>(resume?.characterIds[0] ?? null);
  const [values, setValues] = useState<FieldValues>(resume?.fieldValues ?? {});
  const [watching, setWatching] = useState(false);

  const ready = (characters.data ?? []).filter(
    (c) => c.status === characterStatusSchema.enum.ready
  );
  const picked =
    chosen === null ? (ready[0] ?? null) : (ready.find((c) => c._id === chosen) ?? null);
  const filled = template.fieldSchema.every((f) => !f.required || values[f.key]?.trim());
  const balance = me.data?.creditBalance ?? 0;
  const shortOfCredits = balance < template.costCredits;
  const started = make.data ?? null;
  const locked = make.isPending || started !== null;
  const canSubmit = picked !== null && filled && !shortOfCredits && !make.isPending;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || started) return;
    const fieldValues = Object.fromEntries(
      template.fieldSchema
        .map((f) => [f.key, values[f.key]?.trim() ?? ""])
        .filter(([, value]) => value !== "")
    );
    make.mutate({ characterId: picked._id, fieldValues }, { onSuccess: () => setWatching(true) });
  }

  return (
    <Columns>
      <Preview>
        <video
          src={template.previewUrl}
          poster={template.posterUrl}
          controls
          muted
          loop
          playsInline
          preload="none"
        />
        <Title variant="h1">{template.title}</Title>
        <Meta>
          {t("makeVideo.meta", {
            seconds: template.durationSeconds,
            occasions: template.occasions.map((o) => t(`occasions.${o}`)).join(", "),
          })}
        </Meta>
      </Preview>

      <Form noValidate onSubmit={handleSubmit}>
        <fieldset>
          <Legend>
            <span>1</span>
            {t("makeVideo.who")}
          </Legend>
          <Typography variant="body2" color="text.secondary">
            {t("makeVideo.whoHint")}
          </Typography>
          {characters.isPending && <CircularProgress />}
          {characters.error && <Alert severity="error">{t(errorKey(characters.error))}</Alert>}
          {characters.data?.length === 0 && (
            <NoCharacters>
              <div>
                <strong>{t("makeVideo.noCharacters")}</strong>
                <Typography variant="body2" color="text.secondary">
                  {t("makeVideo.noCharactersHint")}
                </Typography>
              </div>
              <Button component={Link} to={paths.newCharacter} variant="contained" color="inherit">
                {t("makeVideo.makeCharacter")}
              </Button>
            </NoCharacters>
          )}
          {characters.data && characters.data.length > 0 && (
            <CharacterPicker
              characters={characters.data}
              picked={picked?._id ?? null}
              disabled={locked}
              onPick={setChosen}
            />
          )}
        </fieldset>

        {template.fieldSchema.length > 0 && (
          <fieldset>
            <Legend>
              <span>2</span>
              {t("makeVideo.words")}
            </Legend>
            {template.fieldSchema.map((field) => {
              const value = values[field.key] ?? "";
              const counts = { length: value.length, max: field.maxLength };
              return (
                <Field key={field.key}>
                  <FieldHead data-kind={field.kind}>
                    <label htmlFor={`field-${field.key}`}>{field.label}</label>
                    <span>{t(`makeVideo.kind.${field.kind}`)}</span>
                  </FieldHead>
                  <TextField
                    id={`field-${field.key}`}
                    type={field.inputType}
                    value={value}
                    required={field.required}
                    disabled={locked}
                    onChange={(event) =>
                      setValues((old) => ({ ...old, [field.key]: event.target.value }))
                    }
                    helperText={
                      field.kind === fieldKindSchema.enum.diegetic
                        ? t("makeVideo.diegeticHint", counts)
                        : field.inputType === fieldInputTypeSchema.enum.text &&
                          t("makeVideo.length", counts)
                    }
                    slotProps={{ htmlInput: { maxLength: field.maxLength } }}
                  />
                </Field>
              );
            })}
          </fieldset>
        )}

        <Submit>
          {started ? (
            <Button variant="contained" size="large" onClick={() => setWatching(true)}>
              {t("makeVideo.progress")}
            </Button>
          ) : (
            <Button
              type="submit"
              variant="contained"
              size="large"
              disabled={!canSubmit}
              loading={make.isPending}
            >
              {t("makeVideo.submit", { count: template.costCredits })}
            </Button>
          )}
          {!started && me.data && (
            <Typography variant="body2" color={shortOfCredits ? "error" : "text.secondary"}>
              {shortOfCredits
                ? t("makeVideo.short", { count: template.costCredits, balance })
                : t("makeVideo.balance", { count: balance })}
            </Typography>
          )}
        </Submit>
      </Form>

      {started && watching && (
        <MakingDialog
          projectId={started.projectId}
          pastJobId={started.pastJobId}
          label={picked?.label ?? ""}
          onClose={() => setWatching(false)}
          onRetry={() => {
            setWatching(false);
            make.reset();
          }}
        />
      )}
    </Columns>
  );
}
