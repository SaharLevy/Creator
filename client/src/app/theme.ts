import { createTheme } from "@mui/material/styles";

const display = '"Fraunces", Georgia, serif';
const body = '"Inter", system-ui, sans-serif';

/**
 * Dark and warm from day one, so the app never looks like stock Material:
 * near-black surfaces, a gold accent, a serif for headings and Inter for
 * everything else. Fonts load from Google Fonts in `index.html`.
 */
export const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#e2b46a", contrastText: "#1a1408" },
    background: { default: "#0e0d0c", paper: "#171513" },
    text: { primary: "#f3eee6", secondary: "#a89f93" },
    divider: "rgba(243, 238, 230, 0.12)",
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: body,
    h1: { fontFamily: display, fontWeight: 600 },
    h2: { fontFamily: display, fontWeight: 600 },
    h3: { fontFamily: display, fontWeight: 600 },
    h4: { fontFamily: display, fontWeight: 500 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { defaultProps: { elevation: 0 } },
    MuiTextField: { defaultProps: { fullWidth: true } },
  },
});
