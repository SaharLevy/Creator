import { registerBodySchema } from "@creator/shared";
import { Link } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link as RouterLink, useLocation } from "react-router";
import { useRegister } from "../../api/users";
import { AuthForm } from "../../common/AuthForm/AuthForm";
import { paths } from "../../common/paths";

/**
 * The server signs a new account in on register, so there is no login step
 * after it. On success `RequireGuest` redirects, as it does for login.
 */
export function RegisterPage() {
  const { t } = useTranslation();
  const register = useRegister();
  const location = useLocation();

  return (
    <AuthForm
      title={t("register.title")}
      submitLabel={t("register.submit")}
      schema={registerBodySchema}
      passwordHint={t("register.passwordHint")}
      passwordAutoComplete="new-password"
      pending={register.isPending}
      error={register.error}
      onSubmit={(body) => register.mutate(body)}
      footer={
        <>
          {t("register.footerPrompt")}{" "}
          <Link component={RouterLink} to={paths.login} state={location.state}>
            {t("register.footerLink")}
          </Link>
        </>
      }
    />
  );
}
