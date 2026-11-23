import type { LoginBody } from "@creator/shared";
import { Alert, Button, Stack, TextField, Typography } from "@mui/material";
import { type FormEvent, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { errorKey } from "../errorKey";
import { Card, Page } from "./AuthForm.style";

type Field = keyof LoginBody;

type AuthFormProps = {
  title: string;
  submitLabel: string;
  /** `loginBodySchema` or `registerBodySchema` from shared: the client checks what the server will. */
  schema: z.ZodType<LoginBody>;
  /** Shown under the password field when it fails the schema, e.g. "At least 12 characters". */
  passwordHint: string;
  passwordAutoComplete: "current-password" | "new-password";
  pending: boolean;
  /**
   * The last failed submit, shown by its error code (`bad_credentials`,
   * `email_taken`, ...). Hidden while a field is invalid: it belongs to the
   * previous attempt, not the one on screen.
   */
  error: Error | null;
  onSubmit: (body: LoginBody) => void;
  footer: ReactNode;
};

/**
 * The email-and-password card that login and register share. It validates
 * with the shared schema before sending, so the common mistakes never cost
 * a request against the auth rate limit.
 */
export function AuthForm(props: AuthFormProps) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invalid, setInvalid] = useState<Set<Field>>(new Set());

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = props.schema.safeParse({ email: email.trim(), password });
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path[0]);
      setInvalid(new Set(paths.filter((path) => path === "email" || path === "password")));
      return;
    }
    setInvalid(new Set());
    props.onSubmit(result.data);
  }

  return (
    <Page>
      <Card variant="outlined">
        <Stack component="form" spacing={2.5} noValidate onSubmit={handleSubmit}>
          <Typography variant="h4" component="h1" align="center">
            {props.title}
          </Typography>
          {props.error && invalid.size === 0 && (
            <Alert severity="error">{t(errorKey(props.error))}</Alert>
          )}
          <TextField
            label={t("authForm.email")}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={invalid.has("email")}
            helperText={invalid.has("email") ? t("authForm.emailInvalid") : " "}
          />
          <TextField
            label={t("authForm.password")}
            type="password"
            autoComplete={props.passwordAutoComplete}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={invalid.has("password")}
            helperText={invalid.has("password") ? props.passwordHint : " "}
          />
          <Button type="submit" variant="contained" size="large" disabled={props.pending}>
            {props.submitLabel}
          </Button>
          <Typography variant="body2" color="text.secondary" align="center">
            {props.footer}
          </Typography>
        </Stack>
      </Card>
    </Page>
  );
}
