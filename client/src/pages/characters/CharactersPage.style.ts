import { Typography } from "@mui/material";
import { styled } from "@mui/material/styles";
import { Link } from "react-router";
import { pageGutter } from "../../common/layout";

export const Main = styled("main")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(5),
  padding: `${theme.spacing(4)} ${pageGutter} ${theme.spacing(10)}`,
}));

export const Intro = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "flex-end",
  justifyContent: "space-between",
  gap: theme.spacing(2.5),
  "& > div": { display: "flex", flexDirection: "column", gap: theme.spacing(1.5), maxWidth: 640 },
}));

export const Title = styled(Typography)({
  fontSize: "clamp(44px, 5vw, 64px)",
  lineHeight: 1,
}) as typeof Typography;

export const Notice = styled("div")(({ theme }) => ({
  display: "flex",
  justifyContent: "center",
  padding: theme.spacing(6, 0),
}));

/** As many columns as fit, and two on a phone rather than one screen-wide card. */
export const Grid = styled("div")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
  gap: theme.spacing(3, 2),
  alignItems: "start",
  [theme.breakpoints.up("sm")]: {
    gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))",
    gap: theme.spacing(4, 3),
  },
}));

/** Same shape as a card's picture, so the row lines up. */
export const NewTile = styled(Link)(({ theme }) => ({
  aspectRatio: "2 / 3",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: theme.spacing(1),
  padding: theme.spacing(2),
  border: `1.5px dashed ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  color: theme.palette.text.primary,
  textAlign: "center",
  textDecoration: "none",
  "&:hover, &:focus-visible": { borderColor: theme.palette.primary.main },
}));
