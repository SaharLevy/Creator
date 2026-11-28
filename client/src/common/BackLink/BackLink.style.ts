import { styled } from "@mui/material/styles";
import { Link } from "react-router";

/** "‹ Browse" above a page's content: back to the list it was opened from. */
export const BackLink = styled(Link)(({ theme }) => ({
  alignSelf: "flex-start",
  display: "inline-flex",
  alignItems: "center",
  gap: theme.spacing(0.75),
  minHeight: 44,
  fontSize: 14,
  color: theme.palette.text.secondary,
  textDecoration: "none",
  "&::before": { content: '"‹" / ""', fontSize: 20, lineHeight: 1 },
  "&:hover": { color: theme.palette.primary.main },
}));
