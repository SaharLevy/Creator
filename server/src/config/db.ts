import mongoose, { type ClientSession } from "mongoose";

/**
 * One connection per process. `index.ts` and `worker.ts` both call this at
 * startup; tests point `MONGO_URL` at mongodb-memory-server instead.
 *
 * Waits for every registered model's indexes before returning. Mongoose
 * builds them in the background otherwise, and on a fresh database a unique
 * index (`users.email`) that isn't built yet lets duplicates in. Models
 * register on import, which both entrypoints do before calling this.
 */
export async function connectDB(): Promise<void> {
  const uri = process.env.MONGO_URL;
  if (!uri) throw new Error("MONGO_URL is not set");
  await mongoose.connect(uri);
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
  console.log("Connected to MongoDB");
}

/**
 * Runs `work` as one transaction, retried by the driver on a transient
 * conflict, so `work` must be safe to run again. Needs a replica set (one
 * node is enough). Used only where two writes must land together: a credit
 * move's ledger row and balance.
 */
export function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(work);
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}
