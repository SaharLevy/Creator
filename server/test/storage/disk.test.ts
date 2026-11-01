import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Types } from "mongoose";
import { DiskStorage } from "../../src/storage/disk.js";
import { signSession } from "../../src/utils/auth.js";

process.env.SESSION_SECRET = "test-secret-at-least-thirty-two-bytes";

const UPLOAD_URL_BASE = "http://api.test/api/assets/upload";
const FILE_URL_BASE = "http://api.test/api/projects/files";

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

  it("cannot mint browser URLs without a file URL base", async () => {
    await expect(storage.signedBrowserUrl("k", 60)).rejects.toThrow(/file URL base/);
  });

  it("deletes everything under a prefix and leaves its neighbours", async () => {
    await storage.putBytes("projects/p1/j1/master.mp4", Buffer.from("m"), "video/mp4");
    await storage.putBytes("projects/p1/export.mp4", Buffer.from("e"), "video/mp4");
    await storage.putBytes("projects/p2/export.mp4", Buffer.from("o"), "video/mp4");
    await storage.deletePrefix("projects/p1/");
    expect(await storage.exists("projects/p1/j1/master.mp4")).toBe(false);
    expect(await storage.exists("projects/p1/export.mp4")).toBe(false);
    expect(await storage.exists("projects/p2/export.mp4")).toBe(true);
  });

  it.each(["", "/", "projects", "projects/p1", "../", "./", "projects/../", "projects//"])(
    "refuses %j as a prefix, so nothing above a folder is deleted",
    async (prefix) => {
      await storage.putBytes("projects/p1/export.mp4", Buffer.from("e"), "video/mp4");
      await expect(storage.deletePrefix(prefix)).rejects.toThrow(/Not a storage prefix/);
      expect(await storage.exists("projects/p1/export.mp4")).toBe(true);
    }
  );
});

describe("DiskStorage browser URLs", () => {
  let served: DiskStorage;

  beforeEach(() => {
    served = new DiskStorage(root, `${UPLOAD_URL_BASE}/`, `${FILE_URL_BASE}/`);
  });

  /** The token is the last path segment, as the dev route receives it. */
  function tokenOf(url: string): string {
    return url.slice(url.lastIndexOf("/") + 1);
  }

  it("hands out <fileUrlBase>/<token>, and the token names the stored file's path", async () => {
    await served.putBytes("projects/p/export.mp4", Buffer.from("x"), "video/mp4");
    const url = await served.signedBrowserUrl("projects/p/export.mp4", 60);
    expect(url.startsWith(`${FILE_URL_BASE}/`)).toBe(true);
    expect(url.slice(FILE_URL_BASE.length + 1)).toBe(tokenOf(url));
    expect(await served.fileFor(tokenOf(url))).toBe(served.pathOf("projects/p/export.mp4"));
  });

  it("answers null for a valid token whose file isn't there", async () => {
    const url = await served.signedBrowserUrl("projects/p/gone.mp4", 60);
    expect(await served.fileFor(tokenOf(url))).toBeNull();
  });

  it("answers null for an expired token", async () => {
    await served.putBytes("projects/p/export.mp4", Buffer.from("x"), "video/mp4");
    const url = await served.signedBrowserUrl("projects/p/export.mp4", 0);
    expect(await served.fileFor(tokenOf(url))).toBeNull();
  });

  it("answers null for a forged token", async () => {
    expect(await served.fileFor("not.a.token")).toBeNull();
  });

  it("refuses an upload token as a file token, even for a file that exists", async () => {
    await served.putBytes("uploads/u1/a.jpg", Buffer.from("x"), "image/jpeg");
    const uploadUrl = await served.signedPutUrl("uploads/u1/a.jpg", "image/jpeg", 60);
    expect(await served.fileFor(tokenOf(uploadUrl))).toBeNull();
  });

  it("refuses a file token as an upload token, and writes nothing", async () => {
    const url = await served.signedBrowserUrl("uploads/u1/a.jpg", 60);
    expect(await served.receiveUpload(tokenOf(url), Buffer.from("x"), "image/jpeg")).toBe(false);
    expect(await served.exists("uploads/u1/a.jpg")).toBe(false);
  });

  it("refuses a session token, even when a file sits at its subject", async () => {
    const userId = new Types.ObjectId();
    await served.putBytes(userId.toHexString(), Buffer.from("x"), "text/plain");
    expect(await served.fileFor(await signSession(userId))).toBeNull();
  });
});
