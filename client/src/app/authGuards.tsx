import { Alert } from "@mui/material";
import { useTranslation } from "react-i18next";
import { type Location, Navigate, Outlet, useLocation } from "react-router";
import { useMe } from "../api/users";
import { errorKey } from "../common/errorKey";
import { FullPageSpinner } from "../common/FullPageSpinner/FullPageSpinner";
import { paths } from "../common/paths";

/**
 * Wraps every route that needs a session. Sends a guest to `/login`,
 * remembering where they were going. A known user is checked before the
 * error: a failed background refetch sets `isError` while the user is still
 * cached, and that must not blank the app.
 */
export function RequireAuth() {
  const { t } = useTranslation();
  const { data: user, isPending, isError, error } = useMe();
  const location = useLocation();
  if (isPending) return <FullPageSpinner />;
  if (user) return <Outlet />;
  if (isError) return <Alert severity="error">{t(errorKey(error))}</Alert>;
  const from = `${location.pathname}${location.search}${location.hash}`;
  return <Navigate to={paths.login} replace state={{ from }} />;
}

/**
 * Wraps `/login` and `/register`. A signed-in user is sent on, which is also
 * how a successful login or register leaves the page: the mutation writes
 * the user into the `me` cache and this guard redirects. One place
 * navigates, so the pages never race it.
 */
export function RequireGuest() {
  const { data: user, isPending } = useMe();
  const location = useLocation();
  if (isPending) return <FullPageSpinner />;
  if (user) return <Navigate to={redirectTarget(location)} replace />;
  return <Outlet />;
}

/**
 * The page `RequireAuth` bounced the user from, or home. Only an in-app
 * path is accepted, so `state` can't point elsewhere: `//host` and `/\host`
 * both read as another origin to a browser.
 */
function redirectTarget(location: Location): string {
  const from: unknown = (location.state as { from?: unknown } | null)?.from;
  const inApp =
    typeof from === "string" &&
    from.startsWith("/") &&
    !from.startsWith("//") &&
    !from.includes("\\");
  return inApp ? from : paths.home;
}
