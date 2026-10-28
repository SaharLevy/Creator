/** The text of anything thrown, for logs and failure details. */
export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
