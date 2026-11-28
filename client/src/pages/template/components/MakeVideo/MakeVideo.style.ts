import { Typography } from "@mui/material";
import { styled } from "@mui/material/styles";

/** Sample and form side by side; the form drops below on a phone. */
export const Columns = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "flex-start",
  gap: theme.spacing(7),
}));

export const Preview = styled("section")(({ theme }) => ({
  flex: "0 1 360px",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
  "& video": {
    width: "100%",
    aspectRatio: "9 / 16",
    marginBottom: theme.spacing(1.5),
    borderRadius: theme.shape.borderRadius,
    backgroundColor: theme.palette.background.paper,
    objectFit: "cover",
  },
}));

export const Title = styled(Typography)({
  fontSize: "clamp(40px, 4.5vw, 56px)",
  lineHeight: 1,
}) as typeof Typography;

export const Meta = styled("p")(({ theme }) => ({
  margin: 0,
  fontSize: 14,
  color: theme.palette.text.secondary,
  fontVariantNumeric: "tabular-nums",
}));

export const Form = styled("form")(({ theme }) => ({
  flex: "999 1 560px",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(5),
  "& > fieldset": {
    margin: 0,
    padding: 0,
    border: 0,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(2),
  },
}));

/** "1 Who is in it": the step number in the accent, as on the mockup. */
export const Legend = styled("legend")(({ theme }) => ({
  display: "flex",
  alignItems: "baseline",
  gap: theme.spacing(1.5),
  padding: 0,
  marginBottom: theme.spacing(1),
  fontSize: 20,
  fontWeight: 600,
  "& span": { fontFamily: theme.typography.h1.fontFamily, color: theme.palette.primary.main },
}));

export const NoCharacters = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing(2, 3),
  padding: theme.spacing(3),
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
  "& > div": { display: "flex", flexDirection: "column", gap: theme.spacing(0.75), maxWidth: 420 },
}));

export const Field = styled("div")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(1),
  maxWidth: 480,
}));

/** The badge says whether the words sit on top (free later) or are painted in (paid later). */
export const FieldHead = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing(1),
  "& label": { fontSize: 15, fontWeight: 600 },
  "& span": { fontSize: 12, fontWeight: 600, color: theme.palette.success.main },
  '&[data-kind="diegetic"] span': { color: theme.palette.warning.main },
}));

export const Submit = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: theme.spacing(2, 2.5),
  paddingTop: theme.spacing(3),
  borderTop: `1px solid ${theme.palette.divider}`,
}));
