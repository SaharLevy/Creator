import { MutationCache, QueryClient } from "@tanstack/react-query";
import i18n from "i18next";
import { toast } from "sonner";
import { ApiError } from "../common/api";
import { errorKey } from "../common/errorKey";

declare module "@tanstack/react-query" {
  interface Register {
    /** `inlineError`: the page shows this mutation's error itself, so no toast. */
    mutationMeta: { inlineError?: boolean };
  }
}

/**
 * A 4xx answer will be the same on a retry, so only network failures and
 * 5xx are retried, and only once. Every failed mutation shows as a toast
 * unless it is marked `inlineError`, and stays until closed: a paid
 * action's failure must not vanish before it is read. The same error twice
 * (a double submit, a repeat failure) is one toast, not a growing stack,
 * because its key is the toast's id. A failed query does
 * not: the page that needed it shows the error where the content would be.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) =>
        failureCount < 1 &&
        error instanceof ApiError &&
        (error.status === 0 || error.status >= 500),
    },
  },
  mutationCache: new MutationCache({
    onError: (error, _variables, _onMutateResult, mutation) => {
      if (mutation.meta?.inlineError) return;
      const key = errorKey(error);
      toast.error(i18n.t(key), { id: key, duration: Number.POSITIVE_INFINITY });
    },
  }),
});
