import { Typography } from "@mui/material";
import { alpha, styled } from "@mui/material/styles";
import { pageGutter } from "../../common/layout";

export const Main = styled("main")(({ theme }) => ({
  maxWidth: 1280,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3),
  padding: `${theme.spacing(2)} ${pageGutter} ${theme.spacing(10)}`,
}));

/** The video and the panels side by side; the panels drop below on a phone. */
export const Columns = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "flex-start",
  gap: theme.spacing(7),
}));

export const Watch = styled("section")(({ theme }) => ({
  flex: "0 1 380px",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
}));

/** Vertical, like the templates. The player and the poster fill it the same way. */
export const Screen = styled("div")(({ theme }) => ({
  position: "relative",
  aspectRatio: "9 / 16",
  marginBottom: theme.spacing(1.5),
  borderRadius: theme.shape.borderRadius,
  overflow: "hidden",
  backgroundColor: theme.palette.background.paper,
  "& video, & img": { display: "block", width: "100%", height: "100%", objectFit: "cover" },
}));

export const Making = styled("div")(({ theme }) => ({
  position: "absolute",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: theme.spacing(1.5),
  padding: theme.spacing(3),
  textAlign: "center",
  backgroundColor: alpha(theme.palette.background.default, 0.6),
  color: theme.palette.primary.main,
  "& span": { color: theme.palette.text.primary, fontSize: 14, fontWeight: 500 },
}));

export const Title = styled(Typography)({
  fontSize: "clamp(36px, 4vw, 44px)",
  lineHeight: 1,
}) as typeof Typography;

export const Meta = styled("p")(({ theme }) => ({
  margin: 0,
  fontSize: 14,
  color: theme.palette.text.secondary,
}));

/** Sending above changing, as on the mockup. */
export const Side = styled("div")(({ theme }) => ({
  flex: "999 1 560px",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(5),
}));

export const Send = styled("section")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1.75),
  padding: theme.spacing(3),
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
  "& h2": { margin: 0, fontSize: 18, fontWeight: 600 },
}));

export const ShareRow = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: theme.spacing(1.5),
  "& .MuiTextField-root": { flex: "1 1 260px", minWidth: 0 },
}));
