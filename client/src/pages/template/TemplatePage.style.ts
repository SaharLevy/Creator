import { styled } from "@mui/material/styles";
import { Link } from "react-router";
import { pageGutter } from "../../common/layout";

export const Main = styled("main")(({ theme }) => ({
  maxWidth: 1280,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3),
  padding: `${theme.spacing(2)} ${pageGutter} ${theme.spacing(10)}`,
}));

export const Back = styled(Link)(({ theme }) => ({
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
