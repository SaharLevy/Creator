import { type CharacterStatus, characterStatusSchema } from "@creator/shared";
import { alpha, styled } from "@mui/material/styles";

export const Card = styled("article")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
  minWidth: 0,
}));

/**
 * The sheet's face panel is a tall 4:9 head-and-shoulders portrait on
 * white, the head about 70% of its height. A 2:3 crop from a fifth of the
 * way down keeps the hair, the chin and the collar; 4:5 cut into the hair
 * (checked against the spike's sheet, 2026-11-26).
 */
export const Picture = styled("div")(({ theme }) => ({
  position: "relative",
  aspectRatio: "2 / 3",
  marginBottom: theme.spacing(0.5),
  borderRadius: theme.shape.borderRadius,
  overflow: "hidden",
  backgroundColor: theme.palette.background.paper,
  color: alpha(theme.palette.text.primary, 0.16),
  "& img": {
    display: "block",
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: "50% 20%",
  },
  "& svg": { position: "absolute", inset: 0, width: "100%", height: "100%" },
}));

export const Making = styled("div")(({ theme }) => ({
  position: "absolute",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: theme.spacing(1.5),
  backgroundColor: alpha(theme.palette.background.default, 0.62),
  color: theme.palette.warning.main,
  "& span": { color: theme.palette.text.primary, fontSize: 13, fontWeight: 500 },
}));

export const Label = styled("h2")(({ theme }) => ({
  margin: 0,
  fontSize: 18,
  fontWeight: 600,
  color: theme.palette.text.primary,
  overflowWrap: "anywhere",
}));

export const Status = styled("span", { shouldForwardProp: (prop) => prop !== "status" })<{
  status: CharacterStatus;
}>(({ theme, status }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: theme.spacing(1),
  fontSize: 13,
  fontWeight: 500,
  color: {
    [characterStatusSchema.enum.ready]: theme.palette.success.main,
    [characterStatusSchema.enum.pending]: theme.palette.warning.main,
    [characterStatusSchema.enum.rejected]: theme.palette.error.light,
    [characterStatusSchema.enum.failed]: theme.palette.error.light,
  }[status],
}));
