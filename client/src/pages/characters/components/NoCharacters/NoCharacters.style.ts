import { styled } from "@mui/material/styles";

export const Panel = styled("section")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: theme.spacing(6),
  padding: `clamp(${theme.spacing(3)}, 5vw, ${theme.spacing(8)})`,
  borderRadius: 20,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
}));

export const Pitch = styled("div")(({ theme }) => ({
  flex: "1 1 380px",
  minWidth: 0,
  maxWidth: 520,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(2.5),
}));

export const Action = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: theme.spacing(2),
}));

export const Steps = styled("ol")(({ theme }) => ({
  flex: "1 1 380px",
  minWidth: 0,
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3.5),
}));

export const Step = styled("li")(({ theme }) => ({
  display: "flex",
  alignItems: "flex-start",
  gap: theme.spacing(2.5),
  "& > div": { display: "flex", flexDirection: "column", gap: theme.spacing(0.75) },
}));

export const StepNumber = styled("span")(({ theme }) => ({
  flex: "0 0 24px",
  fontFamily: theme.typography.h1.fontFamily,
  fontSize: 28,
  lineHeight: 1,
  color: theme.palette.primary.light,
}));
