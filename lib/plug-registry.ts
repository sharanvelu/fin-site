/**
 * Plug registry domain model — pure. Plug names, types, upload-field
 * validation and plug-source checks, shared by the API routes and the
 * admin panel.
 */
import { isVersion } from "./plug-versions";

export const PLUG_TYPES = ["APP", "ASSET", "GLOBAL"] as const;
export type PlugType = (typeof PLUG_TYPES)[number];

/** Lowercase, filename-safe; equals the plug's file stem and class `name`. */
export const PLUG_NAME_RE = /^[a-z][a-z0-9-]{0,62}[a-z0-9]$/;
const COMMAND_RE = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,63}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

export const MAX_DESCRIPTION = 500;
export const MAX_COMMANDS = 200;

export function isPlugName(value: string): boolean {
  return PLUG_NAME_RE.test(value);
}

export function isPlugType(value: unknown): value is PlugType {
  return (
    typeof value === "string" &&
    (PLUG_TYPES as readonly string[]).includes(value)
  );
}

/** Object-store key of a plug version's file. */
export function objectKey(name: string, version: string): string {
  return `plugs/${name}/${version}/${name}.py`;
}

/** Object-store key of a plug version's docs (its README.md). */
export function docsKey(name: string, version: string): string {
  return `plugs/${name}/${version}/README.md`;
}

/** Object-store key of a plug version's generated manifest. */
export function manifestKey(name: string, version: string): string {
  return `plugs/${name}/${version}/manifest.json`;
}

export const MAX_DOCS_BYTES = 256 * 1024;
export const MAX_MANIFEST_BYTES = 64 * 1024;

/* ---------- docs (README.md) --------------------------------------------- */

export type DocsFrontmatter = { title: string; summary: string };

/**
 * Split a plug README into its frontmatter (`---` / `key: value` lines /
 * `---`) and body. Only flat `key: value` pairs are read; values may be
 * wrapped in matching quotes. Returns null when there is no frontmatter.
 */
export function parseFrontmatter(
  markdown: string,
): { data: Record<string, string>; body: string } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!match) return null;
  const data: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if (
      value.length >= 2 &&
      (value[0] === '"' || value[0] === "'") &&
      value.at(-1) === value[0]
    ) {
      value = value.slice(1, -1);
    }
    data[kv[1]] = value;
  }
  return { data, body: markdown.slice(match[0].length) };
}

/** Markdown with fenced code blocks and inline code spans blanked out. */
function proseOnly(body: string): { text: string; unclosedFence: boolean } {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    out.push(line.replace(/(`+)[^`]*?\1/g, ""));
  }
  return { text: out.join("\n"), unclosedFence: fence !== null };
}

/**
 * Problems with an uploaded README; empty when it is valid UTF-8 with a
 * `title` + `summary` frontmatter, closed code fences, and no raw HTML
 * (put placeholders like `<name>` in backticks). The docs site renders a
 * Markdown subset as text only, so this catches authoring mistakes early.
 */
export function checkDocs(bytes: Uint8Array): {
  problems: string[];
  frontmatter: DocsFrontmatter | null;
} {
  let markdown: string;
  try {
    markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { problems: ["docs are not valid UTF-8"], frontmatter: null };
  }
  const parsed = parseFrontmatter(markdown);
  if (!parsed) {
    return {
      problems: [
        "docs must start with a --- frontmatter block (title, summary)",
      ],
      frontmatter: null,
    };
  }
  const problems: string[] = [];
  const title = parsed.data.title ?? "";
  const summary = parsed.data.summary ?? "";
  if (!title || title.length > 100) {
    problems.push("frontmatter title is required, at most 100 characters");
  }
  if (!summary || summary.length > MAX_DESCRIPTION) {
    problems.push(
      `frontmatter summary is required, at most ${MAX_DESCRIPTION} characters`,
    );
  }
  const { text, unclosedFence } = proseOnly(parsed.body);
  if (unclosedFence) problems.push("a fenced code block is never closed");
  const html = /<[A-Za-z!/][^>\n]*>?/.exec(text);
  if (html) {
    problems.push(
      `raw HTML is not allowed (found '${html[0].slice(0, 40)}'); wrap placeholders in backticks`,
    );
  }
  return {
    problems,
    frontmatter: problems.length ? null : { title, summary },
  };
}

/* ---------- manifest (generated from the plug by fin-plugs) -------------- */

export type ManifestEnvVar = {
  name: string;
  required: boolean;
  default: string | null;
  choices: string[] | null;
  type: string;
  description: string;
};

export type ManifestCommand = {
  name: string;
  help: string;
  aliases: string[];
};

export type ManifestContainer = {
  service: string;
  container_name: string | null;
  image: string;
  /** `host:container/protocol`, or `container/protocol` when unpublished. */
  ports: string[];
  /** `host:container:mode`. */
  volumes: string[];
  web_port: number | null;
  workdir_mount: string | null;
};

/** What fin-plugs' scripts/plug_manifest.py generates from a plug (schema 1). */
export type PlugManifest = {
  schema: 1;
  name: string;
  version: string;
  type: PlugType;
  description: string;
  env: ManifestEnvVar[];
  commands: ManifestCommand[];
  containers: ManifestContainer[];
};

const isStr = (v: unknown): v is string => typeof v === "string";
const isStrOrNull = (v: unknown) => v === null || isStr(v);
const isIntOrNull = (v: unknown) => v === null || Number.isInteger(v);
const isStrArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= 200 && v.every(isStr);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function checkList(
  value: unknown,
  label: string,
  check: (item: Record<string, unknown>) => boolean,
  problems: string[],
) {
  if (!Array.isArray(value) || value.length > MAX_COMMANDS) {
    problems.push(
      `manifest ${label} must be an array of at most ${MAX_COMMANDS}`,
    );
    return;
  }
  value.forEach((item, i) => {
    if (!isObject(item) || !check(item)) {
      problems.push(`manifest ${label}[${i}] is malformed`);
    }
  });
}

/**
 * Parse and shape-check an uploaded manifest against the upload's name and
 * version. Returns every problem at once; unknown keys are ignored.
 */
export function checkManifest(
  bytes: Uint8Array,
  name: string,
  version: string,
): { problems: string[]; manifest: PlugManifest | null } {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { problems: ["manifest is not valid UTF-8 JSON"], manifest: null };
  }
  if (!isObject(raw)) {
    return { problems: ["manifest must be a JSON object"], manifest: null };
  }
  const problems: string[] = [];
  if (raw.schema !== 1) problems.push("manifest schema must be 1");
  if (raw.name !== name) {
    problems.push(`manifest name '${String(raw.name)}', expected '${name}'`);
  }
  if (raw.version !== version) {
    problems.push(
      `manifest version '${String(raw.version)}', expected '${version}'`,
    );
  }
  if (!isPlugType(raw.type)) {
    problems.push(`manifest type must be one of ${PLUG_TYPES.join(", ")}`);
  }
  if (!isStr(raw.description))
    problems.push("manifest description must be a string");
  checkList(
    raw.env,
    "env",
    (v) =>
      isStr(v.name) &&
      typeof v.required === "boolean" &&
      isStrOrNull(v.default) &&
      (v.choices === null || isStrArray(v.choices)) &&
      isStr(v.type) &&
      isStr(v.description),
    problems,
  );
  checkList(
    raw.commands,
    "commands",
    (c) => isStr(c.name) && isStr(c.help) && isStrArray(c.aliases),
    problems,
  );
  checkList(
    raw.containers,
    "containers",
    (c) =>
      isStr(c.service) &&
      isStrOrNull(c.container_name) &&
      isStr(c.image) &&
      isStrArray(c.ports) &&
      isStrArray(c.volumes) &&
      isIntOrNull(c.web_port) &&
      isStrOrNull(c.workdir_mount),
    problems,
  );
  return {
    problems,
    manifest: problems.length ? null : (raw as PlugManifest),
  };
}

export type UploadFields = {
  version: string;
  type: PlugType;
  description: string;
  commands: string[];
  sha256?: string;
  /**
   * Publish an older version below the newest one (e.g. a past image line).
   * It never moves `latest` or the plug's metadata; versions stay immutable.
   */
  backfill: boolean;
};

export type FieldErrors = Partial<Record<keyof UploadFields, string>>;

/**
 * Validate the text fields of an upload. `commands` is a JSON array string
 * (or the values of repeated `commands` fields). Returns every problem at once.
 */
export function validateUploadFields(raw: {
  version: unknown;
  type: unknown;
  description: unknown;
  commands: unknown[];
  sha256: unknown;
  backfill?: unknown;
}): { ok: true; fields: UploadFields } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};

  const version = typeof raw.version === "string" ? raw.version.trim() : "";
  if (!isVersion(version)) {
    errors.version =
      "must be dotted numbers with an optional -N revision (e.g. 8.12.2 or 8.12.2-1)";
  }

  if (!isPlugType(raw.type)) {
    errors.type = `must be one of ${PLUG_TYPES.join(", ")}`;
  }

  const description =
    typeof raw.description === "string" ? raw.description.trim() : "";
  if (!description || description.length > MAX_DESCRIPTION) {
    errors.description = `is required, at most ${MAX_DESCRIPTION} characters`;
  }

  let commands: unknown = raw.commands;
  const first = raw.commands[0];
  if (
    raw.commands.length === 1 &&
    typeof first === "string" &&
    first.trim().startsWith("[")
  ) {
    try {
      commands = JSON.parse(first);
    } catch {
      commands = null;
    }
  }
  const commandList =
    Array.isArray(commands) &&
    commands.length <= MAX_COMMANDS &&
    commands.every((c) => typeof c === "string" && COMMAND_RE.test(c))
      ? [...new Set(commands as string[])].sort()
      : null;
  if (!commandList) {
    errors.commands = `must be a JSON array of at most ${MAX_COMMANDS} command names`;
  }

  let sha256: string | undefined;
  if (typeof raw.sha256 === "string" && raw.sha256 !== "") {
    sha256 = raw.sha256.toLowerCase();
    if (!SHA256_RE.test(sha256)) errors.sha256 = "must be 64 hex characters";
  }

  const backfill = parseFlag(raw.backfill);
  if (backfill === null) errors.backfill = "must be true or false";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    fields: {
      version,
      type: raw.type as PlugType,
      description,
      commands: commandList!,
      sha256,
      backfill: backfill!,
    },
  };
}

/** An optional boolean form field: absent/empty is false; null if invalid. */
function parseFlag(value: unknown): boolean | null {
  if (value === null || value === undefined) return false;
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "" || v === "0" || v === "false") return false;
  if (v === "1" || v === "true") return true;
  return null;
}

/** A plug class attribute: `    name = "redis"`. */
function declaredAttr(source: string, attr: string): string | null {
  const re = new RegExp(`^\\s+${attr}\\s*=\\s*["']([^"']+)["']`, "m");
  return re.exec(source)?.[1] ?? null;
}

/** Problems with an uploaded plug file; empty when it declares name + version. */
export function checkPlugSource(
  source: string,
  name: string,
  version: string,
): string[] {
  const problems: string[] = [];
  const declaredName = declaredAttr(source, "name");
  const declaredVersion = declaredAttr(source, "version");
  if (declaredName !== name) {
    problems.push(
      `file declares name '${declaredName ?? "(none)"}', expected '${name}'`,
    );
  }
  if (declaredVersion !== version) {
    problems.push(
      `file declares version '${declaredVersion ?? "(none)"}', expected '${version}'`,
    );
  }
  return problems;
}

/** Display state of a version row in the admin panel. */
export type VersionState = "latest" | "published" | "yanked" | "pending";

export const VERSION_STATE_META: Record<
  VersionState,
  { label: string; badge: string }
> = {
  latest: {
    label: "Latest",
    badge: "border-accent/40 bg-accent/10 text-accent",
  },
  published: {
    label: "Published",
    badge: "border-term-cyan/40 bg-term-cyan/10 text-term-cyan",
  },
  yanked: {
    label: "Yanked",
    badge: "border-term-yellow/40 bg-term-yellow/10 text-term-yellow",
  },
  pending: {
    label: "Pending upload",
    badge: "border-term-red/40 bg-term-red/10 text-term-red",
  },
};

export function versionState(
  version: { status: string; yanked_at: Date | string | null; id: number },
  latestId: number | null,
): VersionState {
  if (version.status === "pending") return "pending";
  if (version.yanked_at) return "yanked";
  return version.id === latestId ? "latest" : "published";
}
