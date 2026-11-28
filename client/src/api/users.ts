import {
  errorCodeSchema,
  type LoginBody,
  type RegisterBody,
  type User,
  userSchema,
} from "@creator/shared";
import {
  hashKey,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, request, requestNoContent } from "../common/api";

/**
 * The `/api/auth` routes, named as the server's `users` slice names them.
 * Every query that reads the signed-in user shares `meQueryKey`, so login,
 * register and logout update one cache entry and every page sees it.
 */
export const meQueryKey = ["users", "me"] as const;

export function register(body: RegisterBody): Promise<User> {
  return request("/api/auth/register", userSchema, { method: "POST", data: body });
}

export function login(body: LoginBody): Promise<User> {
  return request("/api/auth/login", userSchema, { method: "POST", data: body });
}

export function logout(): Promise<void> {
  return requestNoContent("/api/auth/logout", { method: "POST" });
}

/** The signed-in user, or `null` when there is no valid session. Logged out is not an error. */
export async function me(): Promise<User | null> {
  try {
    return await request("/api/auth/me", userSchema);
  } catch (error) {
    if (error instanceof ApiError && error.code === errorCodeSchema.enum.unauthorized) return null;
    throw error;
  }
}

export function useMe() {
  return useQuery({ queryKey: meQueryKey, queryFn: me });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: register,
    meta: { inlineError: true },
    onSuccess: (user) => switchAccount(queryClient, user),
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: login,
    meta: { inlineError: true },
    onSuccess: (user) => switchAccount(queryClient, user),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: () => switchAccount(queryClient, null),
  });
}

/**
 * Writes the new user (or `null`) into `me` and drops every other cached
 * query, so nothing from the previous account survives, including after a
 * session that simply expired. `me` itself is updated, never removed:
 * `RequireAuth` keeps observing the entry it subscribed to, and a removed
 * entry would leave it showing the old user. A `me` fetch already in flight
 * (a window-focus refetch) is cancelled first, or it could land after the
 * write and put the old account back. Open toasts are the old account's
 * too, so they are closed.
 */
async function switchAccount(queryClient: QueryClient, user: User | null): Promise<void> {
  await queryClient.cancelQueries({ queryKey: meQueryKey });
  queryClient.setQueryData(meQueryKey, user);
  const meHash = hashKey(meQueryKey);
  queryClient.removeQueries({ predicate: (query) => query.queryHash !== meHash });
  toast.dismiss();
}
