const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * "today", "yesterday", "3 days ago", "last week", then a date. Counted in
 * calendar days, so a video made late last night is "yesterday" this
 * morning. A browser clock behind the server's never makes it "tomorrow".
 */
export function timeAgo(iso: string, locale: string, now = new Date()): string {
  const then = new Date(iso);
  const days = Math.max(0, Math.round((startOfDay(now) - startOfDay(then)) / DAY_MS));
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (days < 7) return relative.format(-days, "day");
  if (days < 28) return relative.format(-Math.floor(days / 7), "week");
  return then.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
