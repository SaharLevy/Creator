import { createTheme } from "@mui/material/styles";

const display = '"Anton", "Impact", sans-serif';
const body = '"Inter", system-ui, sans-serif';

/**
 * The Marquee look from the approved home mockup: near-black ground, one
 * coral accent, Anton in uppercase for headings and Inter for everything
 * else. Buttons are pills. Error is pink-red so an invalid field never
 * reads as a focused one. `dark` is set by hand: MUI's derived shade fails
 * AA for the button text on hover. Inter loads up to 600, so bold is 600.
 * Fonts load from Google Fonts in `index.html`.
 */
export const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#FF5B37", light: "#FF7A5C", dark: "#E5512F", contrastText: "#0B0B0D" },
    error: { main: "#F2557A", light: "#FFB4A3" },
    success: { main: "#8FD3A8" },
    warning: { main: "#E8C77A" },
    background: { default: "#0B0B0D", paper: "#1C1B19" },
    text: { primary: "#F4F1EA", secondary: "#A7A39A" },
    divider: "#2E2C28",
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: body,
    fontWeightBold: 600,
    h1: { fontFamily: display, fontWeight: 400, textTransform: "uppercase", lineHeight: 0.95 },
    h2: {
      fontFamily: display,
      fontWeight: 400,
      textTransform: "uppercase",
      letterSpacing: "0.02em",
    },
    h3: { fontFamily: display, fontWeight: 400, textTransform: "uppercase" },
    h4: { fontFamily: display, fontWeight: 400, textTransform: "uppercase" },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 999 } },
    },
    MuiPaper: { defaultProps: { elevation: 0 } },
    MuiTextField: { defaultProps: { fullWidth: true } },
  },
});
