import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useLogout, useMe } from "../../api/users";
import { errorKey } from "../../common/errorKey";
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
          {t("home.summary", { email: user?.email, count: user?.creditBalance ?? 0 })}
        </Typography>
        {logout.error && <Alert severity="error">{t(errorKey(logout.error))}</Alert>}
        <Box>
          <Button variant="outlined" onClick={() => logout.mutate()} disabled={logout.isPending}>
            {t("home.logout")}
          </Button>
        </Box>
      </Stack>
    </Page>
  );
}
