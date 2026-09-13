import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

/**
 * A real MongoDB in memory for repo tests. Call once at the top of a test
 * file; every collection is emptied between tests so cases never see each
 * other's rows. First run downloads a mongod binary (~100 MB) into
 * node_modules/.cache — slow once, cached after.
 */
export function useMongo(): void {
  let server: MongoMemoryServer;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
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
