import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DiskStorage } from "../../src/storage/disk.js";

let root: string;
let storage: DiskStorage;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "creator-disk-"));
  storage = new DiskStorage(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("DiskStorage", () => {
  it("round-trips bytes through a nested key", async () => {
    await storage.putBytes("uploads/u1/a.txt", Buffer.from("hello"), "text/plain");
    expect(await storage.exists("uploads/u1/a.txt")).toBe(true);
    const out = join(root, "..", "creator-disk-out.txt");
    await storage.getToFile("uploads/u1/a.txt", out);
    expect(readFileSync(out, "utf8")).toBe("hello");
    rmSync(out, { force: true });
  });

  it("copies a local file in and deletes it again", async () => {
    const src = join(root, "src.bin");
    writeFileSync(src, "xyz");
    await storage.putFile("masters/m.bin", src, "application/octet-stream");
    expect(await storage.exists("masters/m.bin")).toBe(true);
    await storage.delete("masters/m.bin");
    expect(await storage.exists("masters/m.bin")).toBe(false);
  });

  it("hands out a file:// URL as its signed GET", async () => {
    await storage.putBytes("k.txt", Buffer.from("x"), "text/plain");
    const url = await storage.signedGetUrl("k.txt", 60);
    expect(url.startsWith("file://")).toBe(true);
    expect(url.endsWith("/k.txt")).toBe(true);
  });

  it("refuses a key that climbs out of the root", () => {
    expect(() => storage.pathOf("../escape.txt")).toThrow(/escapes/);
  });

  it("cannot mint upload URLs", async () => {
    await expect(storage.signedPutUrl("k", "text/plain", 60)).rejects.toThrow(/upload URL base/);
  });
});
