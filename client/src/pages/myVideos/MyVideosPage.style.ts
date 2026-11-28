import { Typography } from "@mui/material";
import { styled } from "@mui/material/styles";
import { pageGutter } from "../../common/layout";

export const Main = styled("main")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(5),
  padding: `${theme.spacing(4)} ${pageGutter} ${theme.spacing(10)}`,
}));

export const Intro = styled("div")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1.5),
  maxWidth: 640,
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
  gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
  gap: theme.spacing(3, 2),
  alignItems: "start",
  [theme.breakpoints.up("sm")]: {
    gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
    gap: theme.spacing(4.5, 3),
  },
}));

export const Empty = styled("section")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: theme.spacing(2),
  maxWidth: 520,
  padding: theme.spacing(5),
  borderRadius: 16,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
}));
