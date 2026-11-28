import { styled } from "@mui/material/styles";

export const Body = styled("div")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3),
  padding: theme.spacing(4),
}));

export const Steps = styled("ol")(({ theme }) => ({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(2),
}));

/** A finished step gets a tick, the running one a spinner (from the component), a later one a ring. */
export const Step = styled("li")(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: theme.spacing(1.75),
  minHeight: 24,
  fontSize: 15,
  color: theme.palette.text.secondary,
  '&[data-state="active"]': { color: theme.palette.text.primary },
  '&[data-state="done"]::before': {
    content: '"✓" / ""',
    width: 20,
    textAlign: "center",
    color: theme.palette.success.main,
    fontWeight: 600,
  },
  '&[data-state="waiting"]::before': {
    content: '""',
    width: 16,
    height: 16,
    margin: theme.spacing(0, 0.25),
    borderRadius: "50%",
    border: `2px solid ${theme.palette.divider}`,
  },
}));

export const Actions = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  gap: theme.spacing(1.5),
  "&:empty": { display: "none" },
}));
