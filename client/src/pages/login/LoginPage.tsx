import { loginBodySchema } from "@creator/shared";
import { Link } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link as RouterLink, useLocation } from "react-router";
import { useLogin } from "../../api/users";
import { AuthForm } from "../../common/AuthForm/AuthForm";
import { paths } from "../../common/paths";

/** On success `RequireGuest` redirects, so this page never navigates itself. */
export function LoginPage() {
  const { t } = useTranslation();
  const login = useLogin();
  const location = useLocation();

  return (
    <AuthForm
      title={t("login.title")}
      submitLabel={t("login.submit")}
      schema={loginBodySchema}
      passwordHint={t("login.passwordHint")}
      passwordAutoComplete="current-password"
      pending={login.isPending}
      error={login.error}
      onSubmit={(body) => login.mutate(body)}
      footer={
        <>
          {t("login.footerPrompt")}{" "}
          <Link component={RouterLink} to={paths.register} state={location.state}>
            {t("login.footerLink")}
          </Link>
        </>
      }
    />
  );
}
