import { createReadStream, createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NotFound,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { assertPrefix, type Storage } from "./storage.js";

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * Without these the SDK waits forever, and a hung call holds a finalize slot
 * past the reconciler's release, so a second worker repeats the work. The
 * timeout is on an idle socket, not the whole request: a large master upload
 * that keeps moving is never cut off.
 */
const CONNECT_TIMEOUT_MS = 5_000;
const IDLE_TIMEOUT_MS = 30_000;

/**
 * Cloudflare R2 through the S3 API. R2 was chosen for zero egress: a share
 * link is two hundred people streaming the same file, and on S3 that is the
 * second-biggest bill after the vendor. Nothing here is R2-specific — point
 * `endpoint` at AWS and it is S3. `forcePathStyle` is what R2 expects.
 */
export class S3Storage implements Storage {
  readonly name = "s3";
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3Config) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      requestHandler: { connectionTimeout: CONNECT_TIMEOUT_MS, socketTimeout: IDLE_TIMEOUT_MS },
    });
  }

  async putFile(key: string, localPath: string, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: createReadStream(localPath),
        ContentType: contentType,
      })
    );
  }

  async putBytes(key: string, bytes: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType })
    );
  }

  async getToFile(key: string, localPath: string): Promise<void> {
    const { Body } = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key })
    );
    if (Body === undefined) throw new Error(`Empty object at ${key}`);
    await mkdir(dirname(resolve(localPath)), { recursive: true });
    await pipeline(Body as NodeJS.ReadableStream, createWriteStream(localPath));
  }

  signedGetUrl(key: string, ttlSeconds: number): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: ttlSeconds,
    });
  }

  signedBrowserUrl(key: string, ttlSeconds: number, downloadAs?: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ...(downloadAs && { ResponseContentDisposition: `attachment; filename="${downloadAs}"` }),
      }),
      { expiresIn: ttlSeconds }
    );
  }

  signedPutUrl(key: string, contentType: string, ttlSeconds: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }),
      { expiresIn: ttlSeconds }
    );
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (err) {
      if (err instanceof NotFound) return false;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /**
   * One list page (up to 1,000 keys) per batch delete, until the listing
   * runs out. A batch delete answers 200 even when some keys failed, so its
   * `Errors` are checked: a failure throws before the caller deletes the row
   * that points at the files.
   */
  async deletePrefix(prefix: string): Promise<void> {
    assertPrefix(prefix);
    let token: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token })
      );
      const keys = (page.Contents ?? []).map((o) => ({ Key: o.Key }));
      if (keys.length > 0) {
        const { Errors } = await this.client.send(
          new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys, Quiet: true } })
        );
        if (Errors?.length) {
          throw new Error(
            `${Errors.length} keys under ${prefix} were not deleted, first: ${Errors[0]?.Code}`
          );
        }
      }
      token = page.NextContinuationToken;
    } while (token);
  }
}
