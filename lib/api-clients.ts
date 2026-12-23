/**
 * API clients of the plug registry's private (publish) API — server-only.
 * A client authenticates with HTTP Basic `client_id:client_secret`; only an
 * scrypt hash of the secret is stored, and the secret is shown once.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { db } from "./db";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

export const CLIENT_ID_RE = /^fpc_[0-9a-f]{24}$/;

export type ApiClientRow = {
  id: number;
  client_id: string;
  secret_hash: string;
  name: string;
  description: string | null;
  created_by: string | null;
  created_at: Date;
  last_used_at: Date | null;
  last_used_ip: string | null;
  revoked_at: Date | null;
};

/** `scrypt$<salt>$<hash>` (base64url). */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifySecret(
  secret: string,
  stored: string,
): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(
    secret,
    Buffer.from(salt, "base64url"),
    expected.length,
  );
  return timingSafeEqual(actual, expected);
}

/** Verified against when a client id is unknown, so timing stays uniform. */
let dummyHash: Promise<string> | null = null;

/** Parse `Authorization: Basic base64(client_id:client_secret)`. */
export function parseBasicAuth(
  header: string | null,
): { clientId: string; secret: string } | null {
  if (!header?.startsWith("Basic ")) return null;
  const decoded = Buffer.from(header.slice(6).trim(), "base64").toString(
    "utf8",
  );
  const sep = decoded.indexOf(":");
  if (sep <= 0) return null;
  return { clientId: decoded.slice(0, sep), secret: decoded.slice(sep + 1) };
}

export type AuthResult =
  | { ok: true; client: ApiClientRow }
  | {
      ok: false;
      reason: "missing" | "malformed" | "invalid" | "revoked";
      label: string | null;
    };

export async function authenticateClient(
  authorization: string | null,
): Promise<AuthResult> {
  if (!authorization) return { ok: false, reason: "missing", label: null };
  const creds = parseBasicAuth(authorization);
  if (!creds || !CLIENT_ID_RE.test(creds.clientId)) {
    return {
      ok: false,
      reason: "malformed",
      label: creds?.clientId.slice(0, 64) ?? null,
    };
  }
  const rows = (await db()`
    SELECT * FROM api_clients WHERE client_id = ${creds.clientId}
  `) as ApiClientRow[];
  const client = rows[0];
  dummyHash ??= hashSecret(randomBytes(32).toString("base64url"));
  const valid = await verifySecret(
    creds.secret,
    client?.secret_hash ?? (await dummyHash),
  );
  if (!client || !valid) {
    return { ok: false, reason: "invalid", label: creds.clientId };
  }
  if (client.revoked_at) {
    return { ok: false, reason: "revoked", label: creds.clientId };
  }
  return { ok: true, client };
}

export async function createApiClient(input: {
  name: string;
  description: string | null;
  createdBy: number | null;
}): Promise<{ client: ApiClientRow; clientSecret: string }> {
  const clientId = `fpc_${randomBytes(12).toString("hex")}`;
  const clientSecret = `fps_${randomBytes(32).toString("base64url")}`;
  const rows = (await db()`
    INSERT INTO api_clients (client_id, secret_hash, name, description, created_by)
    VALUES (
      ${clientId},
      ${await hashSecret(clientSecret)},
      ${input.name},
      ${input.description},
      ${input.createdBy}
    )
    RETURNING *
  `) as ApiClientRow[];
  return { client: rows[0], clientSecret };
}

export async function touchApiClient(
  id: number,
  ip: string | null,
): Promise<void> {
  await db()`
    UPDATE api_clients SET last_used_at = now(), last_used_ip = ${ip} WHERE id = ${id}
  `;
}

export async function listApiClients(): Promise<ApiClientRow[]> {
  return (await db()`
    SELECT * FROM api_clients ORDER BY created_at DESC, id DESC
  `) as ApiClientRow[];
}

export async function getApiClient(id: number): Promise<ApiClientRow | null> {
  const rows = (await db()`
    SELECT * FROM api_clients WHERE id = ${id}
  `) as ApiClientRow[];
  return rows[0] ?? null;
}

export async function setApiClientRevoked(
  id: number,
  revoked: boolean,
): Promise<ApiClientRow | null> {
  const rows = (await db()`
    UPDATE api_clients
    SET revoked_at = CASE WHEN ${revoked} THEN now() ELSE NULL END
    WHERE id = ${id}
    RETURNING *
  `) as ApiClientRow[];
  return rows[0] ?? null;
}
