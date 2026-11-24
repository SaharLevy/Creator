import { styled } from "@mui/material/styles";
import { Link, NavLink } from "react-router";
import { pageGutter } from "../layout";

export const Bar = styled("header")(({ theme }) => ({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: theme.spacing(2, 4),
  padding: `${theme.spacing(2.5)} ${pageGutter}`,
}));

export const Brand = styled(Link)(({ theme }) => ({
  fontFamily: theme.typography.h1.fontFamily,
  fontSize: 28,
  letterSpacing: "0.04em",
  color: theme.palette.text.primary,
  textDecoration: "none",
}));

export const Nav = styled("nav")(({ theme }) => ({
  display: "flex",
  flexGrow: 1,
  gap: theme.spacing(3),
}));

/** `NavLink` sets `aria-current="page"` on the link to the page you're on. */
export const NavItem = styled(NavLink)(({ theme }) => ({
  fontWeight: 500,
  color: theme.palette.text.secondary,
  textDecoration: "none",
  "&:hover": { color: theme.palette.primary.main },
  '&[aria-current="page"]': { color: theme.palette.text.primary },
}));

export const Account = styled("div")(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: theme.spacing(1.5),
}));

export const Credits = styled("span")(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: theme.spacing(0, 1.75),
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: 999,
  fontSize: 14,
}));
