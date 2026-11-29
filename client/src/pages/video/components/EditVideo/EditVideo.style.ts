import type { OverlayFont } from "@creator/shared";
import { alpha, styled } from "@mui/material/styles";

/** How each font's sample is drawn. The families load in `index.html`. */
const FONT_LOOK: Record<OverlayFont, { fontFamily: string; fontWeight: number; fontSize: number }> =
  {
    playfair: { fontFamily: '"Playfair Display", serif', fontWeight: 600, fontSize: 24 },
    "great-vibes": { fontFamily: '"Great Vibes", cursive', fontWeight: 400, fontSize: 30 },
    montserrat: { fontFamily: "Montserrat, sans-serif", fontWeight: 600, fontSize: 22 },
    "bebas-neue": { fontFamily: '"Bebas Neue", sans-serif', fontWeight: 400, fontSize: 30 },
  };

export const Form = styled("form")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3.5),
  "& h2": { margin: 0, fontSize: 20, fontWeight: 600 },
  "& > fieldset": {
    margin: 0,
    padding: 0,
    border: 0,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1.5),
  },
  "& > fieldset > legend": {
    padding: 0,
    marginBottom: theme.spacing(1.5),
    fontSize: 15,
    fontWeight: 600,
  },
}));

/** A painted-in answer that differs from the video is outlined, as on the mockup. */
export const Field = styled("div")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
  maxWidth: 480,
  '&[data-changed="true"] .MuiOutlinedInput-notchedOutline': {
    borderColor: theme.palette.warning.main,
  },
}));

/** The badge says whether the words sit on top (free) or are painted in (paid). */
export const FieldHead = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  "& label": { fontSize: 15, fontWeight: 600 },
  "& span": { fontSize: 12, fontWeight: 600, color: theme.palette.success.main },
  '&[data-kind="diegetic"] span': { color: theme.palette.warning.main },
}));

/**
 * A radio drawn as a card or a pill: the input stays in the label, hidden
 * but focusable, so the keyboard and screen readers treat it as a radio.
 */
export const Option = styled("label")(({ theme }) => ({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: theme.spacing(0.75),
  borderRadius: theme.shape.borderRadius,
  cursor: "pointer",
  "& input": { position: "absolute", width: 1, height: 1, opacity: 0 },
  "&:focus-within": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 3 },
  "fieldset:disabled &": { cursor: "default", opacity: 0.6 },
}));

export const Fonts = styled("div")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))",
  gap: theme.spacing(1.5),
  maxWidth: 560,
  "& > label": {
    minHeight: 88,
    padding: theme.spacing(1.25),
    backgroundColor: theme.palette.background.paper,
    boxShadow: `0 0 0 1px ${theme.palette.divider}`,
    "& > span:last-of-type": { fontSize: 12, fontWeight: 500, color: theme.palette.text.secondary },
  },
  '& > label[data-on="true"]': { boxShadow: `0 0 0 2px ${theme.palette.primary.main}` },
}));

export const Sample = styled("span")(({ theme }) => ({
  lineHeight: 1,
  color: theme.palette.text.primary,
  ...Object.fromEntries(
    Object.entries(FONT_LOOK).map(([font, look]) => [`&[data-font="${font}"]`, look])
  ),
}));

export const Swatches = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  gap: theme.spacing(1.5),
}));

export const Swatch = styled(Option)(({ theme }) => ({
  width: 44,
  height: 44,
  borderRadius: 999,
  '&[data-on="true"]': { boxShadow: `0 0 0 2px ${theme.palette.primary.main}` },
  "& > span": {
    width: 32,
    height: 32,
    borderRadius: 999,
    boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.text.primary, 0.25)}`,
  },
}));

export const Positions = styled("div")(({ theme }) => ({
  display: "inline-flex",
  flexWrap: "wrap",
  alignSelf: "flex-start",
  gap: theme.spacing(0.5),
  padding: theme.spacing(0.5),
  borderRadius: 999,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
  "& > label": {
    flexDirection: "row",
    minHeight: 40,
    padding: theme.spacing(0, 2.25),
    borderRadius: 999,
    fontSize: 14,
    fontWeight: 600,
    color: theme.palette.text.secondary,
  },
  '& > label[data-on="true"]': {
    backgroundColor: theme.palette.text.primary,
    color: theme.palette.background.default,
  },
}));

export const Submit = styled("div")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1.5),
  paddingTop: theme.spacing(3),
  borderTop: `1px solid ${theme.palette.divider}`,
  "& > div": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing(2, 2.5),
  },
}));
