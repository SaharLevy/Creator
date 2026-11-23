import { Paper } from "@mui/material";
import { styled } from "@mui/material/styles";

/** Fills the viewport and centres the card both ways. */
export const Page = styled("main")(({ theme }) => ({
  display: "grid",
  placeItems: "center",
  minHeight: "100vh",
  padding: theme.spacing(0, 2),
}));

export const Card = styled(Paper)(({ theme }) => ({
  width: "100%",
  maxWidth: 400,
  padding: theme.spacing(4),
}));
