import type { Theme } from "@mui/material";
import type { CSSProperties } from "react";

/**
 * Sonner's colour variables from the theme. Passed as an inline style, not
 * a styled component: sonner sets them with a selector that beats an
 * emotion class, and only an inline style wins.
 */
export function toasterVariables(theme: Theme) {
  return {
    "--normal-bg": theme.palette.background.paper,
    "--normal-text": theme.palette.text.primary,
    "--normal-border": theme.palette.divider,
    "--error-bg": theme.palette.background.paper,
    "--error-text": theme.palette.text.primary,
    "--error-border": theme.palette.error.main,
    "--border-radius": `${theme.shape.borderRadius}px`,
  } as CSSProperties;
}
