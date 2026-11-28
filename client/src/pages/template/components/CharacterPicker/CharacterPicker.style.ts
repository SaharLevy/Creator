import { styled } from "@mui/material/styles";
import { Link } from "react-router";

export const Grid = styled("div")(({ theme }) => ({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(132px, 1fr))",
  gap: theme.spacing(2),
}));

/** The radio is visually hidden inside its label, so the whole card picks. */
export const Option = styled("label")(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(0.5),
  padding: theme.spacing(1),
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.background.paper,
  boxShadow: `0 0 0 1px ${theme.palette.divider}`,
  cursor: "pointer",
  "& input": { position: "absolute", width: 1, height: 1, opacity: 0 },
  "& strong": { padding: theme.spacing(0.5, 0.5, 0), fontSize: 15, overflowWrap: "anywhere" },
  '&[data-checked="true"]': { boxShadow: `0 0 0 2px ${theme.palette.primary.main}` },
  '&[data-ready="false"]': { opacity: 0.55, cursor: "not-allowed" },
  "&:focus-within": {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: 3,
  },
}));

/** The same 2:3 crop as the Characters page, so a face looks the same in both. */
export const Face = styled("div")(({ theme }) => ({
  position: "relative",
  aspectRatio: "2 / 3",
  marginBottom: theme.spacing(0.5),
  borderRadius: theme.shape.borderRadius,
  overflow: "hidden",
  backgroundColor: theme.palette.background.default,
  color: theme.palette.divider,
  "& img": {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: "50% 20%",
  },
  "& svg": { position: "absolute", inset: 0, width: "100%", height: "100%" },
}));

export const Note = styled("span")(({ theme }) => ({
  padding: theme.spacing(0, 0.5, 0.5),
  fontSize: 12,
  color: theme.palette.text.secondary,
  '&[data-status="ready"]': { color: theme.palette.success.main },
  '&[data-status="pending"]': { color: theme.palette.warning.main },
}));

export const NewTile = styled(Link)(({ theme }) => ({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: theme.spacing(1),
  minHeight: 200,
  padding: theme.spacing(1.5),
  border: `1.5px dashed ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  color: theme.palette.text.primary,
  fontSize: 14,
  fontWeight: 600,
  textDecoration: "none",
  "& > span": { fontSize: 28, lineHeight: 1, color: theme.palette.primary.main },
  "&:hover": { borderColor: theme.palette.primary.main },
}));
