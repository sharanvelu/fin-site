/**
 * Plug registry operations (server-only): read paths for the public API,
 * the publish flow for the private API, and admin operations. Errors are
 * RegistryErrors carrying the HTTP status the API should answer with.
 */
import { createHash } from "node:crypto";
import type { ObjectStore } from "./object-store";
import {
  checkPlugSource,
  isPlugName,
  objectKey,
  type PlugType,
  type UploadFields,
} from "./plug-registry";
import { isVersion, parseVersion } from "./plug-versions";
import {
  RegistryError,
  badRequest,
  conflict,
  notFound,
} from "./registry-errors";
import {
  ensurePlug,
  findPlug,
  findVersion,
  latestInstallableVersion,
  listAllVersions,
  listPublishedVersions,
  markPublished,
  newestPublishedVersion,
  reserveVersion,
  setVersionYanked,
  updatePlugMetadata,
  type PlugRow,
  type VersionRow,
} from "./registry-store";

async function requirePlug(name: string): Promise<PlugRow> {
  const plug = isPlugName(name) ? await findPlug(name) : null;
  if (!plug) throw notFound(`No plug named '${name}'`);
  return plug;
}

/** A plug and its published versions, newest first. */
export async function getPlugDetail(name: string, includeYanked: boolean) {
  const plug = await requirePlug(name);
  const versions = await listPublishedVersions(plug.id, includeYanked);
  const latest = versions.find((v) => !v.yanked_at) ?? null;
  if (!latest && !includeYanked) {
    throw notFound(`Plug '${name}' has no installable version`);
  }
  return { plug, versions, latestVersion: latest?.version ?? null };
}

/**
 * One published version, or the newest installable one for "latest". An
 * exact yanked version stays resolvable (pinned installs keep working);
 * "latest" never resolves to a yanked one.
 */
export async function getVersionDetail(
  name: string,
  version: string,
): Promise<{ plug: PlugRow; version: VersionRow }> {
  if (version !== "latest" && !isVersion(version)) {
    throw notFound(`'${version}' is not a plug version`);
  }
  const plug = await requirePlug(name);
  const row =
    version === "latest"
      ? await latestInstallableVersion(plug.id)
      : await findVersion(plug.id, version);
  if (!row || row.status !== "published") {
    throw notFound(
      version === "latest"
        ? `Plug '${name}' has no installable version`
        : `Plug '${name}' has no version ${version}`,
    );
  }
  return { plug, version: row };
}

/**
 * A published version's file, checked against the sha256 recorded at publish
 * time (a mismatch means the stored object changed — never serve it).
 */
export async function readVersionFile(
  store: ObjectStore,
  plug: PlugRow,
  version: VersionRow,
): Promise<Uint8Array> {
  const body = await store.get(version.object_key);
  const actual = sha256Hex(body);
  if (actual !== version.sha256) {
    throw new RegistryError(
      500,
      "integrity",
      `The stored file of ${plug.name} ${version.version} does not match its published sha256`,
      { expected: version.sha256, actual },
    );
  }
  return body;
}

export type PublishResult = {
  status: "created" | "unchanged";
  plug: PlugRow;
  version: VersionRow;
};

function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Publish one plug version:
 *  1. check the file declares the name + version and matches any sha256;
 *  2. find-or-create the plug; an already-published identical version is a
 *     no-op ("unchanged"), different bytes or a version lower than the newest
 *     published one are rejected (409) unless the upload is a backfill;
 *  3. reserve the version as `pending`, upload the file, then mark it
 *     `published` (refreshing the plug's metadata when it is the newest).
 * A failed upload leaves an invisible `pending` row; retrying is safe.
 */
export async function publishVersion(
  store: ObjectStore,
  name: string,
  fields: UploadFields,
  file: Uint8Array,
  publishedBy: number | null,
): Promise<PublishResult> {
  const { version } = fields;
  const sha256 = sha256Hex(file);
  if (fields.sha256 && fields.sha256 !== sha256) {
    throw badRequest("sha256 does not match the uploaded file", {
      expected: fields.sha256,
      actual: sha256,
    });
  }
  const problems = checkPlugSource(
    new TextDecoder("utf-8").decode(file),
    name,
    version,
  );
  if (problems.length) {
    throw badRequest("The plug file does not match the request", problems);
  }

  const meta = {
    type: fields.type,
    description: fields.description,
    commands: fields.commands,
  };
  const plug = await ensurePlug(name, meta);

  const explainRejection = async (): Promise<PublishResult> => {
    const existing = await findVersion(plug.id, version);
    if (existing?.status === "published") {
      if (existing.sha256 === sha256) {
        return { status: "unchanged", plug, version: existing };
      }
      throw conflict(
        `${name} ${version} is already published with different content; release a new version`,
        { publishedSha256: existing.sha256, uploadedSha256: sha256 },
      );
    }
    const newest = await newestPublishedVersion(plug.id);
    throw conflict(
      `${name} ${version} is lower than the released ${newest?.version ?? "version"}; versions must only increase (publish older versions with backfill=true)`,
    );
  };

  const existing = await findVersion(plug.id, version);
  if (existing?.status === "published") return explainRejection();

  const reserved = await reserveVersion({
    ...meta,
    plugId: plug.id,
    version,
    key: parseVersion(version),
    objectKey: objectKey(name, version),
    sha256,
    sizeBytes: file.byteLength,
    publishedBy,
    allowLower: fields.backfill,
  });
  if (!reserved) return explainRejection();

  await store.put(reserved.object_key, file, sha256);

  const published = await markPublished(reserved);
  return {
    status: "created",
    plug: published.plug ?? plug,
    version: published.version,
  };
}

/* ---------- admin -------------------------------------------------------- */

export async function getPlugForAdmin(name: string) {
  const plug = await requirePlug(name);
  return { plug, versions: await listAllVersions(plug.id) };
}

export async function yankVersion(
  name: string,
  version: string,
  yanked: boolean,
  reason: string | null,
): Promise<VersionRow> {
  const plug = await requirePlug(name);
  const row = await setVersionYanked(plug.id, version, yanked, reason);
  if (!row)
    throw notFound(`Plug '${name}' has no published version ${version}`);
  return row;
}

export async function editPlugMetadata(
  name: string,
  meta: { type: PlugType; description: string },
): Promise<PlugRow> {
  const description = meta.description.trim();
  if (!description) throw badRequest("Description cannot be empty");
  const plug = isPlugName(name)
    ? await updatePlugMetadata(name, { type: meta.type, description })
    : null;
  if (!plug) throw notFound(`No plug named '${name}'`);
  return plug;
}
