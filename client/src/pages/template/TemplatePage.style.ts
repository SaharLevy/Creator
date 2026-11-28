import { styled } from "@mui/material/styles";
import { pageGutter } from "../../common/layout";

export const Main = styled("main")(({ theme }) => ({
  maxWidth: 1280,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing(3),
  padding: `${theme.spacing(2)} ${pageGutter} ${theme.spacing(10)}`,
}));
