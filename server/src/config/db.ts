import mongoose from "mongoose";

/**
 * One connection per process. `index.ts` and `worker.ts` both call this at
 * startup; tests point `MONGO_URL` at mongodb-memory-server instead.
 */
export async function connectDB(): Promise<void> {
  const uri = process.env.MONGO_URL;
  if (!uri) throw new Error("MONGO_URL is not set");
  await mongoose.connect(uri);
  console.log("Connected to MongoDB");
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}
