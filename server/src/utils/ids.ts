import { type ObjectIdString, objectIdString } from "@creator/shared";
import type { Types } from "mongoose";

/** Drops repeated ids, so a many-by-ids count check doesn't read a duplicate as a miss. */
export function uniqueIds(ids: Types.ObjectId[]): Types.ObjectId[] {
  return [...new Map(ids.map((id) => [id.toHexString(), id])).values()];
}

/**
 * The one place an id leaves the server as a response field. Parsed rather
 * than cast, so the brand always comes from zod.
 */
export function toIdString(id: Types.ObjectId): ObjectIdString {
  return objectIdString.parse(id.toHexString());
}
