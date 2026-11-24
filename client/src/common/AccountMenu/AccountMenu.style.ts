import { ButtonBase } from "@mui/material";
import { styled } from "@mui/material/styles";

export const Trigger = styled(ButtonBase)({
  width: 44,
  height: 44,
  borderRadius: 999,
});

export const Initial = styled("span")(({ theme }) => ({
  display: "grid",
  placeItems: "center",
  width: 40,
  height: 40,
  borderRadius: 999,
  backgroundColor: theme.palette.action.selected,
  fontWeight: 600,
}));

export const Summary = styled("div")(({ theme }) => ({
  minWidth: 260,
  padding: theme.spacing(1.5, 2),
}));
