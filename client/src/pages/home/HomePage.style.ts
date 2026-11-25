import { styled } from "@mui/material/styles";
import { pageGutter } from "../../common/layout";

export const Main = styled("main")(({ theme }) => ({
  paddingBottom: theme.spacing(7),
}));

export const Notice = styled("div")(({ theme }) => ({
  display: "flex",
  justifyContent: "center",
  padding: `${theme.spacing(6)} ${pageGutter}`,
}));
