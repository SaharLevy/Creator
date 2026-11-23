import { Box, Button, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useLogout, useMe } from "../../api/users";
import { Page } from "./HomePage.style";

/** Placeholder until the gallery lands: proves the session round-trip and gives logout a home. */
export function HomePage() {
  const { t } = useTranslation();
  const { data: user } = useMe();
  const logout = useLogout();

  return (
    <Page>
      <Stack spacing={2}>
        <Typography variant="h3" component="h1">
          {t("home.title")}
        </Typography>
        <Typography color="text.secondary">
          {t("home.signedInAs", { email: user?.email })} ·{" "}
          {t("home.credits", { count: user?.creditBalance ?? 0 })}
        </Typography>
        <Box>
          <Button variant="outlined" onClick={() => logout.mutate()} disabled={logout.isPending}>
            {t("home.logout")}
          </Button>
        </Box>
      </Stack>
    </Page>
  );
}
