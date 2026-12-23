/**
 * DB access for the plug registry (server-only). All queries are
 * parameterized via the Neon tagged-template client from lib/db.ts. The Neon
 * HTTP driver has no interactive transactions, so every invariant is held by
 * a single atomic statement (or one non-interactive `transaction([...])`)
 * plus the table's unique constraints.
 */
import { db } from "./db";
import type { PlugType } from "./plug-registry";
import type { VersionKey } from "./plug-versions";

export type PlugRow = {
  id: number;
  name: string;
  type: PlugType;
  description: string;
  commands: string[];
  created_at: Date;
  updated_at: Date;
};

export type VersionStatus = "pending" | "published";

export type VersionRow = {
  id: number;
  plug_id: number;
  version: string;
  version_base: number[];
  version_revision: number;
  status: VersionStatus;
  type: PlugType;
  description: string;
  commands: string[];
  object_key: string;
  sha256: string;
  size_bytes: number;
  published_by: number | null;
  created_at: Date;
  published_at: Date | null;
  yanked_at: Date | null;
  yank_reason: string | null;
  /** Docs (README.md + manifest.json); all null when published without. */
  docs_key: string | null;
  docs_sha256: string | null;
  docs_size: number | null;
  manifest_key: string | null;
  manifest_sha256: string | null;
};

export type PlugSummaryRow = PlugRow & { latest_version: string };

/* ---------- public reads ------------------------------------------------- */

/** `%…%` ILIKE pattern with the user's wildcards escaped. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Plugs with at least one installable (published, not yanked) version. */
export async function listInstallablePlugs(opts: {
  q?: string | null;
  type?: PlugType | null;
}): Promise<PlugSummaryRow[]> {
  const q = opts.q?.trim() || null;
  const pattern = q ? likePattern(q) : null;
  const type = opts.type ?? null;
  return (await db()`
    SELECT p.*, l.version AS latest_version
    FROM plugs p
    JOIN LATERAL (
      SELECT v.version FROM plug_versions v
      WHERE v.plug_id = p.id AND v.status = 'published' AND v.yanked_at IS NULL
      ORDER BY v.version_base DESC, v.version_revision DESC
      LIMIT 1
    ) l ON true
    WHERE (${pattern}::text IS NULL OR p.name ILIKE ${pattern} OR p.description ILIKE ${pattern})
      AND (${type}::text IS NULL OR p.type = ${type})
    ORDER BY p.name
  `) as PlugSummaryRow[];
}

export async function findPlug(name: string): Promise<PlugRow | null> {
  const rows = (await db()`
    SELECT * FROM plugs WHERE name = ${name}
  `) as PlugRow[];
  return rows[0] ?? null;
}

/** Published versions, newest first (yanked ones only when asked). */
export async function listPublishedVersions(
  plugId: number,
  includeYanked: boolean,
): Promise<VersionRow[]> {
  return (await db()`
    SELECT * FROM plug_versions
    WHERE plug_id = ${plugId} AND status = 'published'
      AND (${includeYanked} OR yanked_at IS NULL)
    ORDER BY version_base DESC, version_revision DESC
  `) as VersionRow[];
}

/** One version of a plug, any status. */
export async function findVersion(
  plugId: number,
  version: string,
): Promise<VersionRow | null> {
  const rows = (await db()`
    SELECT * FROM plug_versions WHERE plug_id = ${plugId} AND version = ${version}
  `) as VersionRow[];
  return rows[0] ?? null;
}

export async function latestInstallableVersion(
  plugId: number,
): Promise<VersionRow | null> {
  const rows = (await db()`
    SELECT * FROM plug_versions
    WHERE plug_id = ${plugId} AND status = 'published' AND yanked_at IS NULL
    ORDER BY version_base DESC, version_revision DESC
    LIMIT 1
  `) as VersionRow[];
  return rows[0] ?? null;
}

/** The newest published version, yanked included (versions must only increase). */
export async function newestPublishedVersion(
  plugId: number,
): Promise<VersionRow | null> {
  const rows = (await db()`
    SELECT * FROM plug_versions
    WHERE plug_id = ${plugId} AND status = 'published'
    ORDER BY version_base DESC, version_revision DESC
    LIMIT 1
  `) as VersionRow[];
  return rows[0] ?? null;
}

/* ---------- publishing --------------------------------------------------- */

export type PlugMetadata = {
  type: PlugType;
  description: string;
  commands: string[];
};

/** Find-or-create a plug by name; metadata applies only when it is created. */
export async function ensurePlug(
  name: string,
  meta: PlugMetadata,
): Promise<PlugRow> {
  const rows = (await db()`
    INSERT INTO plugs (name, type, description, commands)
    VALUES (${name}, ${meta.type}, ${meta.description}, ${meta.commands})
    ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
    RETURNING *
  `) as PlugRow[];
  return rows[0];
}

export type ReserveInput = PlugMetadata & {
  plugId: number;
  version: string;
  key: VersionKey;
  objectKey: string;
  sha256: string;
  sizeBytes: number;
  /** The version's docs, when the upload carried them. */
  docs: {
    docsKey: string;
    docsSha256: string;
    docsSize: number;
    manifestKey: string;
    manifestSha256: string;
  } | null;
  publishedBy: number | null;
  /** A backfill: allow a version below the newest published one. */
  allowLower: boolean;
};

/**
 * Reserve a version as `pending` (insert, or refresh an earlier pending
 * attempt) in one atomic statement. Returns null — and changes nothing —
 * when the version is already published or (unless `allowLower`) a higher
 * version is published.
 */
export async function reserveVersion(
  input: ReserveInput,
): Promise<VersionRow | null> {
  const docs = input.docs;
  const rows = (await db()`
    INSERT INTO plug_versions (
      plug_id, version, version_base, version_revision, type, description,
      commands, object_key, sha256, size_bytes, published_by,
      docs_key, docs_sha256, docs_size, manifest_key, manifest_sha256
    )
    SELECT
      ${input.plugId}, ${input.version}, ${input.key.base}::int[], ${input.key.revision},
      ${input.type}, ${input.description}, ${input.commands}::text[],
      ${input.objectKey}, ${input.sha256}, ${input.sizeBytes}, ${input.publishedBy},
      ${docs?.docsKey ?? null}, ${docs?.docsSha256 ?? null}, ${docs?.docsSize ?? null}::int,
      ${docs?.manifestKey ?? null}, ${docs?.manifestSha256 ?? null}
    WHERE ${input.allowLower}::boolean OR NOT EXISTS (
      SELECT 1 FROM plug_versions
      WHERE plug_id = ${input.plugId} AND status = 'published'
        AND (version_base, version_revision) > (${input.key.base}::int[], ${input.key.revision}::int)
    )
    ON CONFLICT (plug_id, version) DO UPDATE SET
      type = EXCLUDED.type,
      description = EXCLUDED.description,
      commands = EXCLUDED.commands,
      object_key = EXCLUDED.object_key,
      sha256 = EXCLUDED.sha256,
      size_bytes = EXCLUDED.size_bytes,
      published_by = EXCLUDED.published_by,
      docs_key = EXCLUDED.docs_key,
      docs_sha256 = EXCLUDED.docs_sha256,
      docs_size = EXCLUDED.docs_size,
      manifest_key = EXCLUDED.manifest_key,
      manifest_sha256 = EXCLUDED.manifest_sha256
    WHERE plug_versions.status = 'pending'
    RETURNING *
  `) as VersionRow[];
  return rows[0] ?? null;
}

/**
 * Mark a reserved version published and — atomically, in the same
 * transaction — refresh the plug's metadata from it when it is now the
 * newest installable version.
 */
export async function markPublished(
  version: VersionRow,
): Promise<{ version: VersionRow; plug: PlugRow | null }> {
  const sql = db();
  const [published, plugs] = (await sql.transaction([
    sql`
      UPDATE plug_versions SET status = 'published', published_at = now()
      WHERE id = ${version.id} AND status = 'pending'
      RETURNING *
    `,
    sql`
      UPDATE plugs SET
        type = ${version.type},
        description = ${version.description},
        commands = ${version.commands}::text[],
        updated_at = now()
      WHERE id = ${version.plug_id}
        AND ${version.id} = (
          SELECT id FROM plug_versions
          WHERE plug_id = ${version.plug_id} AND status = 'published' AND yanked_at IS NULL
          ORDER BY version_base DESC, version_revision DESC
          LIMIT 1
        )
      RETURNING *
    `,
  ])) as [VersionRow[], PlugRow[]];
  return { version: published[0] ?? version, plug: plugs[0] ?? null };
}

/* ---------- admin -------------------------------------------------------- */

export type AdminPlugRow = PlugRow & {
  published: number;
  yanked: number;
  pending: number;
  last_published_at: Date | null;
};

export async function listPlugsForAdmin(): Promise<AdminPlugRow[]> {
  return (await db()`
    SELECT p.*,
      count(v.id) FILTER (WHERE v.status = 'published')::int AS published,
      count(v.id) FILTER (WHERE v.yanked_at IS NOT NULL)::int AS yanked,
      count(v.id) FILTER (WHERE v.status = 'pending')::int AS pending,
      max(v.published_at) AS last_published_at
    FROM plugs p
    LEFT JOIN plug_versions v ON v.plug_id = p.id
    GROUP BY p.id
    ORDER BY p.name
  `) as AdminPlugRow[];
}

/** Every version row (pending and yanked included), newest first. */
export async function listAllVersions(plugId: number): Promise<VersionRow[]> {
  return (await db()`
    SELECT * FROM plug_versions WHERE plug_id = ${plugId}
    ORDER BY version_base DESC, version_revision DESC
  `) as VersionRow[];
}

export async function setVersionYanked(
  plugId: number,
  version: string,
  yanked: boolean,
  reason: string | null,
): Promise<VersionRow | null> {
  const rows = (await db()`
    UPDATE plug_versions SET
      yanked_at = CASE WHEN ${yanked} THEN now() ELSE NULL END,
      yank_reason = CASE WHEN ${yanked} THEN ${reason}::text ELSE NULL END
    WHERE plug_id = ${plugId} AND version = ${version} AND status = 'published'
    RETURNING *
  `) as VersionRow[];
  return rows[0] ?? null;
}

export async function updatePlugMetadata(
  name: string,
  meta: { type: PlugType; description: string },
): Promise<PlugRow | null> {
  const rows = (await db()`
    UPDATE plugs SET type = ${meta.type}, description = ${meta.description}, updated_at = now()
    WHERE name = ${name}
    RETURNING *
  `) as PlugRow[];
  return rows[0] ?? null;
}
