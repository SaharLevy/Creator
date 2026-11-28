import { useTheme } from "@mui/material";
import { Toaster as Sonner } from "sonner";
import { toasterVariables } from "./Toaster.style";

/**
 * Where every `toast()` shows: bottom left, in the theme's colours. An open
 * MUI menu or dialog hides everything outside itself from screen readers,
 * this included, so a menu item whose action can fail closes its menu first.
 */
export function Toaster() {
  const theme = useTheme();
  return (
    <Sonner
      position="bottom-left"
      theme={theme.palette.mode}
      richColors
      closeButton
      style={toasterVariables(theme)}
      toastOptions={{ style: { fontFamily: theme.typography.fontFamily } }}
    />
  );
}
