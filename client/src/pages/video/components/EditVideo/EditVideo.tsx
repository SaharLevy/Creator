import {
  type FieldValues,
  fieldInputTypeSchema,
  fieldKindSchema,
  type OverlayConfig,
  overlayFontSchema,
  overlayPositionSchema,
  type Project,
  type Template,
} from "@creator/shared";
import { Button, TextField, Typography } from "@mui/material";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMe } from "../../../../api/users";
import { useEditVideo } from "../../useEditVideo";
import {
  Field,
  FieldHead,
  Fonts,
  Form,
  Option,
  Positions,
  Sample,
  Submit,
  Swatch,
  Swatches,
} from "./EditVideo.style";

/** The colours on offer, from the mockup. A stored colour outside them is offered first. */
const COLORS = {
  white: "#FFFFFF",
  cream: "#F4F1EA",
  gold: "#E8C77A",
  coral: "#FF5B37",
  ink: "#0B0B0D",
};

type ColorName = keyof typeof COLORS | "current";

/**
 * Change the words and the look of a finished video. The form starts from
 * what is stored and is remounted when the project changes, so after a
 * change lands it shows what the video now holds. A changed answer that is
 * painted into the scene turns the free button into the paid one, with a
 * way back to the old words. That split is only a hint here: the server
 * refuses a free change to a painted-in answer either way. An optional
 * answer left empty is left out, as on the template page.
 */
export function EditVideo({
  project,
  template,
  overlayConfig,
  disabled,
}: {
  project: Project;
  template: Template;
  overlayConfig: OverlayConfig;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const edit = useEditVideo(project._id);
  const storedLook = { ...overlayConfig, color: overlayConfig.color.toUpperCase() };
  const [values, setValues] = useState<FieldValues>(project.fieldValues);
  const [look, setLook] = useState<OverlayConfig>(storedLook);

  const stored = (key: string) => project.fieldValues[key] ?? "";
  const current = (key: string) => values[key]?.trim() ?? "";
  const changed = template.fieldSchema.filter((f) => current(f.key) !== stored(f.key));
  const paid = changed.some((f) => f.kind === fieldKindSchema.enum.diegetic);
  const lookChanged =
    look.font !== storedLook.font ||
    look.color !== storedLook.color ||
    look.position !== storedLook.position;
  const filled = template.fieldSchema.every((f) => !f.required || current(f.key));
  const balance = me.data?.creditBalance ?? 0;
  const shortOfCredits = paid && me.data !== undefined && balance < template.costCredits;
  const locked = disabled || edit.isPending;
  const canSubmit = (changed.length > 0 || lookChanged) && filled && !shortOfCredits && !locked;
  const firstLine = template.fieldSchema.find((f) => f.kind === fieldKindSchema.enum.overlay);
  const sample = (firstLine && current(firstLine.key)) || t("video.edit.sample");
  const offered = Object.entries(COLORS) as [ColorName, string][];
  const colors: [ColorName, string][] = offered.some(([, hex]) => hex === storedLook.color)
    ? offered
    : [["current", storedLook.color], ...offered];

  function save() {
    if (!canSubmit) return;
    const fieldValues = Object.fromEntries(
      template.fieldSchema.map((f) => [f.key, current(f.key)]).filter(([, value]) => value !== "")
    );
    edit.mutate({ fieldValues, overlayConfig: look, paid });
  }

  /** Enter in a field saves a free change only: a paid one starts from the button that shows its price. */
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!paid) save();
  }

  function keepOldWords() {
    setValues((old) => {
      const kept = { ...old };
      for (const f of template.fieldSchema) {
        if (f.kind === fieldKindSchema.enum.diegetic) kept[f.key] = stored(f.key);
      }
      return kept;
    });
  }

  return (
    <Form noValidate onSubmit={handleSubmit}>
      <h2>{t("video.edit.title")}</h2>

      {template.fieldSchema.map((field) => {
        const value = values[field.key] ?? "";
        const counts = { length: value.length, max: field.maxLength };
        return (
          <Field key={field.key} data-changed={changed.includes(field)}>
            <FieldHead data-kind={field.kind}>
              <label htmlFor={`edit-${field.key}`}>{field.label}</label>
              <span>{t(`video.edit.kind.${field.kind}`)}</span>
            </FieldHead>
            <TextField
              id={`edit-${field.key}`}
              type={field.inputType}
              value={value}
              required={field.required}
              disabled={locked}
              onChange={(event) =>
                setValues((old) => ({ ...old, [field.key]: event.target.value }))
              }
              helperText={
                field.kind === fieldKindSchema.enum.diegetic
                  ? t("video.edit.diegeticHint", counts)
                  : field.inputType === fieldInputTypeSchema.enum.text &&
                    t("makeVideo.length", counts)
              }
              slotProps={{ htmlInput: { maxLength: field.maxLength } }}
            />
          </Field>
        );
      })}

      <fieldset disabled={locked}>
        <legend>{t("video.edit.font")}</legend>
        <Fonts>
          {overlayFontSchema.options.map((font) => (
            <Option key={font} data-on={look.font === font}>
              <input
                type="radio"
                name="font"
                checked={look.font === font}
                onChange={() => setLook((old) => ({ ...old, font }))}
              />
              <Sample aria-hidden="true" data-font={font}>
                {sample}
              </Sample>
              <span>{t(`video.edit.fonts.${font}`)}</span>
            </Option>
          ))}
        </Fonts>
      </fieldset>

      <fieldset disabled={locked}>
        <legend>{t("video.edit.color")}</legend>
        <Swatches>
          {colors.map(([name, hex]) => (
            <Swatch key={name} data-on={look.color === hex}>
              <input
                type="radio"
                name="color"
                checked={look.color === hex}
                onChange={() => setLook((old) => ({ ...old, color: hex }))}
                aria-label={t(`video.edit.colors.${name}`)}
              />
              <span style={{ backgroundColor: hex }} />
            </Swatch>
          ))}
        </Swatches>
      </fieldset>

      <fieldset disabled={locked}>
        <legend>{t("video.edit.position")}</legend>
        <Positions>
          {overlayPositionSchema.options.map((position) => (
            <Option key={position} data-on={look.position === position}>
              <input
                type="radio"
                name="position"
                checked={look.position === position}
                onChange={() => setLook((old) => ({ ...old, position }))}
              />
              {t(`video.edit.positions.${position}`)}
            </Option>
          ))}
        </Positions>
      </fieldset>

      <Submit>
        <div>
          {paid ? (
            <>
              <Button variant="contained" size="large" disabled={!canSubmit} onClick={save}>
                {t("video.edit.paid", { count: template.costCredits })}
              </Button>
              <Button color="inherit" size="large" disabled={locked} onClick={keepOldWords}>
                {t("video.edit.keepOld")}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="submit"
                variant="contained"
                color="inherit"
                size="large"
                disabled={!canSubmit}
              >
                {t("video.edit.free")}
              </Button>
              <Typography variant="body2" color="text.secondary">
                {t("video.edit.freeNote")}
              </Typography>
            </>
          )}
        </div>
        {paid && (
          <Typography variant="body2" color={shortOfCredits ? "error" : "text.secondary"}>
            {shortOfCredits
              ? t("makeVideo.short", { count: template.costCredits, balance })
              : t("video.edit.paidNote")}
          </Typography>
        )}
      </Submit>
    </Form>
  );
}
