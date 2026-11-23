import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../common/api";

/**
 * A 4xx answer will be the same on a retry, so only network failures and
 * 5xx are retried, and only once.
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
});
