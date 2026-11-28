import { alpha, styled, type Theme } from "@mui/material/styles";
import { type PhotoState, photoStateSchema } from "../../usePhotos";

function stateColor(theme: Theme, state: PhotoState): string {
  if (state === photoStateSchema.enum.usable) return theme.palette.success.main;
  if (state === photoStateSchema.enum.checking) return theme.palette.warning.main;
  return theme.palette.error.light;
}

const mayCount = (state: PhotoState) =>
  state === photoStateSchema.enum.checking || state === photoStateSchema.enum.usable;

/** Square, and a photo that won't count is dimmed so the usable ones stand out. */
export const Tile = styled("div", { shouldForwardProp: (prop) => prop !== "state" })<{
  state: PhotoState;
}>(({ theme, state }) => ({
  position: "relative",
  aspectRatio: "1 / 1",
  borderRadius: theme.shape.borderRadius,
  overflow: "hidden",
  backgroundColor: theme.palette.background.paper,
  "& img": {
    display: "block",
    width: "100%",
    height: "100%",
    objectFit: "cover",
    opacity: mayCount(state) ? 1 : 0.35,
  },
}));

/** A 44px target around a small dark disc, so it is easy to hit without covering the photo. */
export const Remove = styled("button")(({ theme }) => ({
  position: "absolute",
  top: theme.spacing(0.25),
  right: theme.spacing(0.25),
  width: 44,
  height: 44,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  border: 0,
  background: "transparent",
  color: theme.palette.text.primary,
  cursor: "pointer",
  "& span": {
    width: 26,
    height: 26,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    backgroundColor: alpha(theme.palette.background.default, 0.7),
  },
  "&:focus-visible span": { outline: `2px solid ${theme.palette.primary.main}` },
}));

export const Badge = styled("span", { shouldForwardProp: (prop) => prop !== "state" })<{
  state: PhotoState;
}>(({ theme, state }) => ({
  position: "absolute",
  left: theme.spacing(1),
  bottom: theme.spacing(1),
  display: "inline-flex",
  alignItems: "center",
  gap: theme.spacing(0.75),
  padding: theme.spacing(0.5, 1),
  borderRadius: Number(theme.shape.borderRadius) / 2,
  backgroundColor: theme.palette.background.default,
  color: stateColor(theme, state),
  fontSize: 12,
  fontWeight: 600,
}));
