import { styled } from "@mui/material/styles";

export const Panel = styled("aside")(({ theme }) => ({
  flex: "1 1 280px",
  maxWidth: 360,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3),
  padding: theme.spacing(3),
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
}));

export const Group = styled("div")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1.5),
  "& h2": { margin: 0, fontSize: 15, fontWeight: 600 },
  "& ul": {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1.25),
  },
}));

/** A tick for a good tip, a cross for one to skip, drawn in CSS so the list stays plain text. */
export const Tip = styled("li", { shouldForwardProp: (prop) => prop !== "good" })<{
  good?: boolean;
}>(({ theme, good }) => ({
  display: "flex",
  gap: theme.spacing(1.25),
  fontSize: 14,
  lineHeight: 1.45,
  "&::before": {
    content: good ? '"✓" / ""' : '"✕" / ""',
    flex: "0 0 16px",
    fontWeight: 600,
    color: good ? theme.palette.success.main : theme.palette.error.light,
  },
}));

export const Private = styled("p")(({ theme }) => ({
  margin: 0,
  paddingTop: theme.spacing(2),
  borderTop: `1px solid ${theme.palette.divider}`,
  fontSize: 13,
  lineHeight: 1.5,
  color: theme.palette.text.secondary,
}));
