import i18n from "i18next";
import { toast } from "sonner";
import { shareHref } from "../api/projects";

/** Copies a video's public link. A browser that refuses the clipboard gets the link in the toast instead. */
export async function copyShareLink(shareSlug: string) {
  const url = shareHref(shareSlug);
  try {
    await navigator.clipboard.writeText(url);
    toast.success(i18n.t("myVideos.copied"));
  } catch {
    toast.error(i18n.t("myVideos.copyFailed", { url }));
  }
}
