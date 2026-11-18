import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";

/**
 * A real MongoDB in memory for repo tests. Call once at the top of a test
 * file; every collection is emptied between tests so cases never see each
 * other's rows. A one-node replica set, like dev and prod, because credit
 * moves run in transactions. First run downloads a mongod binary (~100 MB)
 * into node_modules/.cache — slow once, cached after.
 */
export function useMongo(): void {
  let server: MongoMemoryReplSet;

  beforeAll(async () => {
    server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(server.getUri());
  });

  afterEach(async () => {
    const collections = Object.values(mongoose.connection.collections);
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await server.stop();
  });
}
