import { MutationCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "../common/api";
import { showError } from "../common/Toaster/showError";

declare module "@tanstack/react-query" {
  interface Register {
    /** `inlineError`: the page shows this mutation's error itself, so no toast. */
    mutationMeta: { inlineError?: boolean };
  }
}

/**
 * A 4xx answer will be the same on a retry, so only network failures and
 * 5xx are retried, and only once. Every failed mutation shows as a toast
 * unless it is marked `inlineError`. It stays until closed or the account
 * changes; a later success does not clear it, since it may belong to
 * another action. A failed query is not toasted: the page that needed it
 * shows the error where the content would be.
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
      if (!mutation.meta?.inlineError) showError(error);
    },
  }),
});
