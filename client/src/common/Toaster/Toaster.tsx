import { useTheme } from "@mui/material";
import type { CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";

/**
 * Where every `toast()` shows: bottom left, in the theme's colours. An open
 * MUI menu or dialog hides everything outside itself from screen readers,
 * this included, so a menu item whose action can fail closes its menu first.
 * The colours are inline, not in a `.style.ts`: sonner sets these variables
 * with a selector that beats an emotion class, and only an inline style wins.
 */
export function Toaster() {
  const theme = useTheme();
  const colours = {
    "--normal-bg": theme.palette.background.paper,
    "--normal-text": theme.palette.text.primary,
    "--normal-border": theme.palette.divider,
    "--error-bg": theme.palette.background.paper,
    "--error-text": theme.palette.text.primary,
    "--error-border": theme.palette.error.main,
    "--border-radius": `${theme.shape.borderRadius}px`,
  } as CSSProperties;

  return (
    <Sonner
      position="bottom-left"
      theme={theme.palette.mode}
      richColors
      closeButton
      style={colours}
      toastOptions={{ style: { fontFamily: theme.typography.fontFamily } }}
    />
  );
}
