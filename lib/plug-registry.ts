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
