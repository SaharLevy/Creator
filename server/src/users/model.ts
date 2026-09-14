import { model, Schema } from "mongoose";

/**
 * `passwordHash` is named for what it holds, never what they typed.
 * `creditBalance` is a cache of the ledger sum, deducted with a guarded
 * `$inc` so two concurrent renders cannot both pass the check; if it ever
 * disagrees with the ledger, the ledger is right. `emailVerifiedAt` is a
 * date rather than a boolean because "when" costs nothing to store.
 */
const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    creditBalance: { type: Number, required: true, default: 0 },
    emailVerifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const User = model("User", userSchema);
export { userSchema };
