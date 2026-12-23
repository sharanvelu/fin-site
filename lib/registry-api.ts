/**
 * HTTP plumbing for the registry API route handlers (server-only): JSON
 * responses, error mapping, serializers, upload parsing, and
 * withClientAuth — the gate every private (publish) call goes through.
 */
import {
  authenticateClient,
  touchApiClient,
  type ApiClientRow,
} from "./api-clients";
import { countRecent, recordAudit } from "./audit-store";
import { clientIpFromHeaders } from "./ip-allowlist";
import {
  MAX_DOCS_BYTES,
  MAX_MANIFEST_BYTES,
  isPlugName,
  validateUploadFields,
  type UploadFields,
} from "./plug-registry";
import type { DocsUpload } from "./registry";
import { RegistryError, badRequest } from "./registry-errors";
import { registryLimits } from "./registry-limits";
import type { PlugRow, PlugSummaryRow, VersionRow } from "./registry-store";

/* ---------- responses ---------------------------------------------------- */

/** Public JSON, cacheable at the CDN for a short time. */
export function publicJson(body: unknown, maxAge = 60): Response {
  return Response.json(body, {
    headers: {
      "Cache-Control": `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 5}`,
    },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof RegistryError) {
    return Response.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  console.error(error);
  return Response.json(
    { error: { code: "internal", message: "Internal server error" } },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

/* ---------- serializers -------------------------------------------------- */

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

/** The plug source inside JSON — what clients install from (proxy-safe). */
export function sourceUrl(origin: string, name: string, version: string) {
  return `${origin}/api/v1/plugs/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}/source`;
}

/** The plug file, served by the registry itself (immutable per version). */
export function fileUrl(origin: string, name: string, version: string) {
  return `${origin}/api/v1/plugs/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}/file`;
}

/** Stable download endpoint (302 to a short-lived object-store URL). */
export function downloadUrl(origin: string, name: string, version: string) {
  return `${origin}/api/v1/plugs/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}/download`;
}

/** A version's docs: README + manifest as JSON (immutable per version). */
export function docsUrl(origin: string, name: string, version: string) {
  return `${origin}/api/v1/plugs/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}/docs`;
}

export function serializeSummary(plug: PlugSummaryRow) {
  return {
    name: plug.name,
    type: plug.type,
    description: plug.description,
    commands: plug.commands,
    latest_version: plug.latest_version,
    updated_at: iso(plug.updated_at),
  };
}

export function serializeVersion(origin: string, plug: PlugRow, v: VersionRow) {
  return {
    name: plug.name,
    version: v.version,
    type: v.type,
    description: v.description,
    commands: v.commands,
    sha256: v.sha256,
    size: v.size_bytes,
    published_at: iso(v.published_at),
    yanked: v.yanked_at !== null,
    yank_reason: v.yank_reason,
    file: `${plug.name}.py`,
    docs_sha256: v.docs_sha256,
    source_url: sourceUrl(origin, plug.name, v.version),
    file_url: fileUrl(origin, plug.name, v.version),
    download_url: downloadUrl(origin, plug.name, v.version),
    docs_url: v.docs_sha256 ? docsUrl(origin, plug.name, v.version) : null,
  };
}

export function serializeVersionList(
  origin: string,
  plug: PlugRow,
  versions: VersionRow[],
) {
  return versions.map((v) => ({
    version: v.version,
    published_at: iso(v.published_at),
    sha256: v.sha256,
    size: v.size_bytes,
    yanked: v.yanked_at !== null,
    docs_sha256: v.docs_sha256,
    source_url: sourceUrl(origin, plug.name, v.version),
    file_url: fileUrl(origin, plug.name, v.version),
    download_url: downloadUrl(origin, plug.name, v.version),
    docs_url: v.docs_sha256 ? docsUrl(origin, plug.name, v.version) : null,
  }));
}

/* ---------- upload parsing ----------------------------------------------- */

/** An optional upload part: its bytes, or null when absent. */
async function optionalPart(
  form: FormData,
  field: string,
  filename: string,
  max: number,
): Promise<Uint8Array | null> {
  const part = form.get(field);
  if (part === null) return null;
  if (!(part instanceof File)) throw badRequest(`${field} must be a file`);
  if (part.name && part.name !== filename) {
    throw badRequest(`${field} must be named ${filename} (got ${part.name})`);
  }
  if (part.size === 0) throw badRequest(`${field} is empty`);
  if (part.size > max) throw badRequest(`${field} is larger than ${max} bytes`);
  return new Uint8Array(await part.arrayBuffer());
}

/**
 * The multipart publish body: version, type, description, commands (a JSON
 * array string, or repeated fields), optional sha256 and backfill, file
 * (<name>.py), and optionally the docs: `docs` (README.md) together with
 * `manifest` (manifest.json) — both or neither.
 */
export async function parseUpload(
  name: string,
  request: Request,
): Promise<{
  fields: UploadFields;
  file: Uint8Array;
  docs: DocsUpload | null;
}> {
  if (!isPlugName(name)) {
    throw badRequest(
      `'${name}' is not a valid plug name (lowercase letters, digits, dashes)`,
    );
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest("Expected a multipart/form-data body");
  }
  const result = validateUploadFields({
    version: form.get("version"),
    type: form.get("type"),
    description: form.get("description"),
    commands: form.getAll("commands"),
    sha256: form.get("sha256"),
    backfill: form.get("backfill"),
  });
  if (!result.ok) throw badRequest("Invalid upload fields", result.errors);

  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Missing file");
  if (file.name && file.name !== `${name}.py`) {
    throw badRequest(`The file must be named ${name}.py (got ${file.name})`);
  }
  const max = registryLimits.maxPlugBytes();
  if (file.size === 0) throw badRequest("The file is empty");
  if (file.size > max) throw badRequest(`The file is larger than ${max} bytes`);
  const readme = await optionalPart(form, "docs", "README.md", MAX_DOCS_BYTES);
  const manifest = await optionalPart(
    form,
    "manifest",
    "manifest.json",
    MAX_MANIFEST_BYTES,
  );
  if ((readme === null) !== (manifest === null)) {
    throw badRequest("docs and manifest must be uploaded together");
  }
  return {
    fields: result.fields,
    file: new Uint8Array(await file.arrayBuffer()),
    docs: readme && manifest ? { readme, manifest } : null,
  };
}

/* ---------- the private-API gate ----------------------------------------- */

export type ClientContext = {
  client: ApiClientRow;
  ip: string | null;
  /** Fill in to enrich the audit entry. */
  audit: { target?: string; metadata?: Record<string, unknown> };
};

/**
 * Run a private-API handler: block IPs with too many recent failed logins,
 * authenticate the client (HTTP Basic client_id:client_secret), rate-limit
 * it, and audit every outcome with IP, user agent, status and timing.
 */
export async function withClientAuth(
  request: Request,
  action: string,
  handler: (ctx: ClientContext) => Promise<Response>,
): Promise<Response> {
  const started = performance.now();
  const ip = clientIpFromHeaders(request.headers);
  const base = {
    action,
    method: request.method,
    path: new URL(request.url).pathname,
    ip,
    userAgent: request.headers.get("user-agent")?.slice(0, 512) ?? null,
  };
  const elapsed = () => Math.round(performance.now() - started);

  if (
    ip &&
    (await countRecent({ ip, action: "auth.failed" }, 600)) >=
      registryLimits.authFailuresPerIp()
  ) {
    await recordAudit({
      ...base,
      actorType: "anonymous",
      action: "auth.blocked",
      outcome: "failure",
      statusCode: 429,
      durationMs: elapsed(),
    });
    return errorResponse(
      new RegistryError(
        429,
        "rate_limited",
        "Too many failed authentication attempts; try again later",
      ),
    );
  }

  const auth = await authenticateClient(request.headers.get("authorization"));
  if (!auth.ok) {
    await recordAudit({
      ...base,
      actorType: "anonymous",
      actorLabel: auth.label,
      action: "auth.failed",
      outcome: "failure",
      statusCode: 401,
      durationMs: elapsed(),
      metadata: { reason: auth.reason, attemptedAction: action },
    });
    const response = errorResponse(
      new RegistryError(
        401,
        "unauthorized",
        auth.reason === "revoked"
          ? "Client credentials are revoked"
          : "Invalid client credentials",
      ),
    );
    response.headers.set("WWW-Authenticate", 'Basic realm="fin plug registry"');
    return response;
  }

  const { client } = auth;
  const actor = {
    ...base,
    actorType: "client" as const,
    apiClientId: client.id,
    actorLabel: client.client_id,
  };

  if (
    (await countRecent({ apiClientId: client.id }, 60)) >=
    registryLimits.clientRequestsPerMinute()
  ) {
    await recordAudit({
      ...actor,
      action: "client.rate_limited",
      outcome: "failure",
      statusCode: 429,
      durationMs: elapsed(),
    });
    return errorResponse(
      new RegistryError(429, "rate_limited", "Rate limit exceeded"),
    );
  }

  const ctx: ClientContext = { client, ip, audit: {} };
  let response: Response;
  let error: unknown;
  try {
    response = await handler(ctx);
  } catch (caught) {
    error = caught;
    response = errorResponse(caught);
  }
  await Promise.all([
    recordAudit({
      ...actor,
      target: ctx.audit.target ?? null,
      outcome: response.status < 400 ? "success" : "failure",
      statusCode: response.status,
      durationMs: elapsed(),
      metadata: {
        ...ctx.audit.metadata,
        ...(error instanceof RegistryError
          ? { error: error.code, message: error.message }
          : error
            ? { error: "internal" }
            : {}),
      },
    }),
    touchApiClient(client.id, ip),
  ]);
  return response;
}
