/**
 * True when `err` is Mongo's duplicate-key error (11000) on the unique index
 * over `field`. Lets a caller tell "this random value collided, pick another"
 * apart from every other failure, which must still surface.
 */
export function isDuplicateKeyError(err: unknown, field: string): boolean {
  if (typeof err !== "object" || err === null) return false;
  const { code, keyPattern } = err as { code?: unknown; keyPattern?: Record<string, unknown> };
  return code === 11000 && keyPattern !== undefined && field in keyPattern;
}
