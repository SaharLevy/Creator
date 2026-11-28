import { alpha, keyframes, styled } from "@mui/material/styles";
import { Link } from "react-router";

const popIn = keyframes({
  from: { opacity: 0, transform: "scale(0.88)" },
  to: { opacity: 1, transform: "scale(1)" },
});

export const Card = styled(Link)(({ theme }) => ({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(0.5),
  color: "inherit",
  textDecoration: "none",
  "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 4 },
}));

export const Poster = styled("div")(({ theme }) => ({
  position: "relative",
  aspectRatio: "9 / 16",
  marginBottom: theme.spacing(0.75),
  borderRadius: 12,
  overflow: "hidden",
  backgroundColor: theme.palette.background.paper,
  "& img": { width: "100%", height: "100%", objectFit: "cover" },
}));

export const Length = styled("span")(({ theme }) => ({
  position: "absolute",
  left: theme.spacing(1.5),
  bottom: theme.spacing(1.5),
  padding: theme.spacing(0.5, 1),
  borderRadius: 6,
  backgroundColor: theme.palette.background.default,
  fontSize: 12,
  fontWeight: 600,
}));

/** Wider than the card and lifted above it, like a streaming service's hover card. */
export const Preview = styled("div")(({ theme }) => ({
  position: "absolute",
  top: theme.spacing(-3),
  left: "-15%",
  right: "-15%",
  zIndex: 10,
  borderRadius: 14,
  overflow: "hidden",
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 24px 48px ${alpha(theme.palette.common.black, 0.75)}, 0 0 0 1px ${theme.palette.divider}`,
  transformOrigin: "50% 30%",
  animation: `${popIn} 180ms ease both`,
  "& video": { display: "block", width: "100%", aspectRatio: "4 / 5", objectFit: "cover" },
}));

export const PreviewBody = styled("div")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
  padding: theme.spacing(1.75, 1.75, 2),
}));
