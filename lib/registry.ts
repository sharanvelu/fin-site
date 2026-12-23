/**
 * Plug registry operations (server-only): read paths for the public API,
 * the publish flow for the private API, and admin operations. Errors are
 * RegistryErrors carrying the HTTP status the API should answer with.
 */
import { createHash } from "node:crypto";
import type { ObjectStore } from "./object-store";
import {
  checkDocs,
  checkManifest,
  checkPlugSource,
  docsKey,
  isPlugName,
  manifestKey,
  objectKey,
  parseFrontmatter,
  type PlugManifest,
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

/** A published version's docs, verified against their recorded sha256s. */
export type VersionDocs = {
  title: string;
  summary: string;
  /** The README body, frontmatter removed. */
  markdown: string;
  manifest: PlugManifest;
  docsSha256: string;
  manifestSha256: string;
};

async function readVerified(
  store: ObjectStore,
  key: string,
  expected: string,
  what: string,
): Promise<Uint8Array> {
  const body = await store.get(key);
  const actual = sha256Hex(body);
  if (actual !== expected) {
    throw new RegistryError(
      500,
      "integrity",
      `The stored ${what} does not match its published sha256`,
      { expected, actual },
    );
  }
  return body;
}

/**
 * A published version's docs (README + manifest), or null when the version
 * was published without docs. Both objects are checked against the sha256s
 * recorded at publish time.
 */
export async function readVersionDocs(
  store: ObjectStore,
  plug: PlugRow,
  version: VersionRow,
): Promise<VersionDocs | null> {
  if (
    !version.docs_key ||
    !version.docs_sha256 ||
    !version.manifest_key ||
    !version.manifest_sha256
  ) {
    return null;
  }
  const label = `${plug.name} ${version.version}`;
  const [readme, manifest] = await Promise.all([
    readVerified(
      store,
      version.docs_key,
      version.docs_sha256,
      `docs of ${label}`,
    ),
    readVerified(
      store,
      version.manifest_key,
      version.manifest_sha256,
      `manifest of ${label}`,
    ),
  ]);
  const decoder = new TextDecoder("utf-8");
  const parsed = parseFrontmatter(decoder.decode(readme));
  return {
    title: parsed?.data.title ?? plug.name,
    summary: parsed?.data.summary ?? version.description,
    markdown: parsed?.body ?? decoder.decode(readme),
    manifest: JSON.parse(decoder.decode(manifest)) as PlugManifest,
    docsSha256: version.docs_sha256,
    manifestSha256: version.manifest_sha256,
  };
}

/** The docs parts of a publish: the plug's README.md and its manifest. */
export type DocsUpload = { readme: Uint8Array; manifest: Uint8Array };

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
 *  3. reserve the version as `pending`, upload the file (and its docs), then
 *     mark it `published` (refreshing the plug's metadata when it is the
 *     newest).
 * A failed upload leaves an invisible `pending` row; retrying is safe.
 *
 * Docs are immutable with the version: a published version is "unchanged"
 * only when both its file and its README match. The manifest is generated
 * from the file, so it is not compared: the one stored at first publish
 * stays, and later regenerations (e.g. by a newer fincli) are ignored.
 */
export async function publishVersion(
  store: ObjectStore,
  name: string,
  fields: UploadFields,
  file: Uint8Array,
  publishedBy: number | null,
  docs: DocsUpload | null = null,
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
  let docsSha256: string | null = null;
  if (docs) {
    const docsProblems = [
      ...checkDocs(docs.readme).problems,
      ...checkManifest(docs.manifest, name, version).problems,
    ];
    if (docsProblems.length) {
      throw badRequest("The docs are invalid", docsProblems);
    }
    docsSha256 = sha256Hex(docs.readme);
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
      if (existing.sha256 !== sha256) {
        throw conflict(
          `${name} ${version} is already published with different content; release a new version`,
          { publishedSha256: existing.sha256, uploadedSha256: sha256 },
        );
      }
      if ((existing.docs_sha256 ?? null) !== docsSha256) {
        throw conflict(
          existing.docs_sha256
            ? `${name} ${version} is already published with different docs; release a new version`
            : `${name} ${version} is already published without docs; release a new version`,
          {
            publishedDocsSha256: existing.docs_sha256,
            uploadedDocsSha256: docsSha256,
          },
        );
      }
      return { status: "unchanged", plug, version: existing };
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
    docs:
      docs && docsSha256
        ? {
            docsKey: docsKey(name, version),
            docsSha256,
            docsSize: docs.readme.byteLength,
            manifestKey: manifestKey(name, version),
            manifestSha256: sha256Hex(docs.manifest),
          }
        : null,
    publishedBy,
    allowLower: fields.backfill,
  });
  if (!reserved) return explainRejection();

  await store.put(reserved.object_key, file, sha256);
  if (docs && reserved.docs_key && reserved.manifest_key) {
    await store.put(
      reserved.docs_key,
      docs.readme,
      reserved.docs_sha256!,
      "text/markdown; charset=utf-8",
    );
    await store.put(
      reserved.manifest_key,
      docs.manifest,
      reserved.manifest_sha256!,
      "application/json",
    );
  }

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
