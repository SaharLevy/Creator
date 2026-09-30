import type { Types } from "mongoose";

/** Drops repeated ids, so a many-by-ids count check doesn't read a duplicate as a miss. */
export function uniqueIds(ids: Types.ObjectId[]): Types.ObjectId[] {
  return [...new Map(ids.map((id) => [id.toHexString(), id])).values()];
}
