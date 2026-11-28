import i18n from "i18next";
import { toast } from "sonner";
import { errorKey } from "../errorKey";

/**
 * A failed action's error as a toast, kept until closed: a paid action's
 * failure must not vanish before it is read. The same error twice (a
 * double submit, a repeat failure) is one toast, because its key is the
 * toast's id. Callable outside React, as the query client does.
 */
export function showError(error: Error) {
  const key = errorKey(error);
  toast.error(i18n.t(key), { id: key, duration: Number.POSITIVE_INFINITY });
}
