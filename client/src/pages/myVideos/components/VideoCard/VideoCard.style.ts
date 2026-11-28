import { type ProjectStatus, projectStatusSchema } from "@creator/shared";
import { alpha, styled } from "@mui/material/styles";

export const Card = styled("article")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
  minWidth: 0,
}));

/** The templates are vertical video, so the poster is too. A draft has no poster yet and is dimmed. */
export const Picture = styled("div", { shouldForwardProp: (prop) => prop !== "dim" })<{
  dim: boolean;
}>(({ theme, dim }) => ({
  position: "relative",
  aspectRatio: "9 / 16",
  marginBottom: theme.spacing(0.5),
  borderRadius: theme.shape.borderRadius,
  overflow: "hidden",
  backgroundColor: theme.palette.background.paper,
  color: alpha(theme.palette.text.primary, dim ? 0.08 : 0.16),
  "& img": { display: "block", width: "100%", height: "100%", objectFit: "cover" },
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
  backgroundColor: alpha(theme.palette.background.default, 0.55),
  color: theme.palette.primary.main,
  "& span": { color: theme.palette.text.primary, fontSize: 13, fontWeight: 500 },
}));

export const Title = styled("h2")(({ theme }) => ({
  margin: 0,
  fontSize: 17,
  fontWeight: 600,
  color: theme.palette.text.primary,
  overflowWrap: "anywhere",
  "& a": { color: "inherit", textDecoration: "none" },
  "& a:hover": { color: theme.palette.primary.main },
}));

export const Meta = styled("span")(({ theme }) => ({
  fontSize: 13,
  color: theme.palette.text.secondary,
}));

export const Status = styled("span", { shouldForwardProp: (prop) => prop !== "status" })<{
  status: ProjectStatus;
}>(({ theme, status }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: theme.spacing(1),
  fontSize: 13,
  fontWeight: 500,
  color: {
    [projectStatusSchema.enum.complete]: theme.palette.success.main,
    [projectStatusSchema.enum.rendering]: theme.palette.warning.main,
    [projectStatusSchema.enum.failed]: theme.palette.error.light,
    [projectStatusSchema.enum.draft]: theme.palette.text.secondary,
  }[status],
}));

export const Actions = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  gap: theme.spacing(1),
}));
