import { Typography } from "@mui/material";
import { styled } from "@mui/material/styles";
import { Link } from "react-router";
import { pageGutter } from "../../common/layout";

export const Main = styled("main")(({ theme }) => ({
  maxWidth: 1200,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3.5),
  padding: `${theme.spacing(3)} ${pageGutter} ${theme.spacing(10)}`,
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

export const Title = styled(Typography)(({ theme }) => ({
  marginTop: theme.spacing(-1.5),
  fontSize: "clamp(40px, 5vw, 56px)",
  lineHeight: 1,
})) as typeof Typography;

/** Form and tips side by side; the tips drop below when there is no room. */
export const Columns = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "flex-start",
  gap: theme.spacing(6),
}));

export const Form = styled("form")(({ theme }) => ({
  flex: "1 1 560px",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(4.5),
  "& > fieldset": {
    margin: 0,
    padding: 0,
    border: 0,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1.75),
  },
  "& > fieldset > legend": { padding: 0, fontSize: 15, fontWeight: 600 },
}));

/** The usable count turns green at the minimum, so "enough" reads at a glance. */
export const PhotosHead = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "space-between",
  gap: theme.spacing(1, 2),
  fontSize: 13,
  color: theme.palette.text.secondary,
  "& strong": { fontWeight: 600, fontVariantNumeric: "tabular-nums" },
  '& strong[data-enough="true"]': { color: theme.palette.success.main },
}));

export const PhotoGrid = styled("div")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
  gap: theme.spacing(1.5),
}));

/** The file input is visually hidden inside its label, so the whole tile opens the picker. */
export const AddTile = styled("label")(({ theme }) => ({
  position: "relative",
  aspectRatio: "1 / 1",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: theme.spacing(0.5),
  border: `1.5px dashed ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  "& > span": { fontSize: 28, lineHeight: 1, color: theme.palette.primary.main },
  "& input": { position: "absolute", width: 1, height: 1, opacity: 0 },
  "&:hover, &:focus-within": { borderColor: theme.palette.primary.main },
}));

export const Consent = styled("div")(({ theme }) => ({
  display: "flex",
  gap: theme.spacing(1),
  alignItems: "flex-start",
  padding: theme.spacing(2, 2.5, 2, 1),
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
  "& label": { paddingTop: theme.spacing(1), fontSize: 14, lineHeight: 1.6, cursor: "pointer" },
}));

export const Submit = styled("div")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: theme.spacing(2, 2.5),
}));
