/**
 * Plug files (and their docs) in Neon Object Storage (S3-compatible), via the AWS SDK
 * (server-only). Configured lazily — never at module load — from the
 * AWS-standard variables `neon env pull` writes (AWS_ENDPOINT_URL_S3,
 * AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) plus PLUGS_BUCKET, a
 * PRIVATE bucket: files are served by the registry itself (`/file`, read via
 * `get`) or through short-lived presigned URLs (`/download`).
 */
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export interface ObjectStore {
  /** Store an object; `contentType` defaults to a Python source file. */
  put(
    key: string,
    body: Uint8Array,
    sha256: string,
    contentType?: string,
  ): Promise<void>;
  /** The object's bytes. */
  get(key: string): Promise<Uint8Array>;
  /** A short-lived URL anyone can GET the object from. */
  presignGet(
    key: string,
    ttlSeconds: number,
    filename: string,
  ): Promise<string>;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set — add it to .env.`);
  return value;
}

class S3ObjectStore implements ObjectStore {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}

  async put(
    key: string,
    body: Uint8Array,
    sha256: string,
    contentType = "text/x-python; charset=utf-8",
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
        Metadata: { sha256 },
      }),
    );
  }

  async get(key: string): Promise<Uint8Array> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!res.Body) throw new Error(`Object ${key} has no body`);
    return res.Body.transformToByteArray();
  }

  presignGet(key: string, ttlSeconds: number, filename: string) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${filename}"`,
      }),
      { expiresIn: ttlSeconds },
    );
  }
}

let store: ObjectStore | null = null;

export function objectStore(): ObjectStore {
  if (!store) {
    const client = new S3Client({
      endpoint: requireEnv("AWS_ENDPOINT_URL_S3"),
      region: requireEnv("AWS_REGION"),
      credentials: {
        accessKeyId: requireEnv("AWS_ACCESS_KEY_ID"),
        secretAccessKey: requireEnv("AWS_SECRET_ACCESS_KEY"),
      },
      forcePathStyle: true, // Neon Object Storage is path-style only
      // Only send/validate checksums when an operation requires them: newer
      // SDKs default to CRC32 trailers, which S3-compatible stores may reject.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    store = new S3ObjectStore(client, requireEnv("PLUGS_BUCKET"));
  }
  return store;
}
