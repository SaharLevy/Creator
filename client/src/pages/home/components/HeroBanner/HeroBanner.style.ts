import { alpha, styled } from "@mui/material/styles";
import { pageGutter } from "../../../../common/layout";

/** A phone shows the tall poster; from `sm` up the hero is a wide band. */
export const Banner = styled("section")(({ theme }) => ({
  position: "relative",
  display: "flex",
  alignItems: "flex-end",
  aspectRatio: "3 / 4",
  margin: `${theme.spacing(1)} ${pageGutter} 0`,
  borderRadius: 20,
  overflow: "hidden",
  backgroundColor: theme.palette.background.paper,
  [theme.breakpoints.up("sm")]: { aspectRatio: "auto", minHeight: "clamp(480px, 56vw, 720px)" },
}));

export const Art = styled("picture")({
  position: "absolute",
  inset: 0,
  "& img": { width: "100%", height: "100%", objectFit: "cover" },
});

/** Darkens the left and bottom so the title reads over any key art. */
export const Scrim = styled("div")(({ theme }) => {
  const ground = theme.palette.background.default;
  return {
    position: "absolute",
    inset: 0,
    background: [
      `linear-gradient(to right, ${alpha(ground, 0.9)} 0%, ${alpha(ground, 0.55)} 38%, ${alpha(ground, 0)} 65%)`,
      `linear-gradient(to top, ${alpha(ground, 0.85)} 0%, ${alpha(ground, 0)} 45%)`,
    ].join(", "),
  };
});

export const Copy = styled("div")(({ theme }) => ({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(2),
  maxWidth: 620,
  padding: "clamp(24px, 5vw, 64px)",
  "& h1": { fontSize: "clamp(48px, 7.5vw, 104px)" },
}));

export const Eyebrow = styled("span")(({ theme }) => ({
  fontSize: 13,
  fontWeight: 600,
  letterSpacing: "0.14em",
  textTransform: "uppercase",
  color: theme.palette.primary.light,
}));
