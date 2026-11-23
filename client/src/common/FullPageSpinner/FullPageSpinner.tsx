import { CircularProgress } from "@mui/material";
import { Centered } from "./FullPageSpinner.style";

/** Holds the screen while the session is checked, so a guard never flashes the wrong page. */
export function FullPageSpinner() {
  return (
    <Centered>
      <CircularProgress />
    </Centered>
  );
}
