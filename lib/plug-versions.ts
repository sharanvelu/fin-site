/**
 * Plug versions — pure. Dotted numbers with an optional -N revision
 * (`8.12.2`, `8.12.2-1`, `2026.12.7`), ported from fin-plugs'
 * scripts/plug_versions.py: compare the numeric base first, then the
 * revision, so 8.12.2 < 8.12.2-1 < 8.12.3.
 */

export const VERSION_RE = /^\d+(\.\d+)*(-[1-9]\d*)?$/;

export type VersionKey = { base: number[]; revision: number };

export function isVersion(value: string): boolean {
  return VERSION_RE.test(value);
}

export function parseVersion(version: string): VersionKey {
  if (!isVersion(version)) {
    throw new Error(`'${version}' is not a plug version`);
  }
  const [base, revision] = version.split("-");
  return {
    base: base.split(".").map((part) => Number.parseInt(part, 10)),
    revision: revision ? Number.parseInt(revision, 10) : 0,
  };
}

/** Python tuple ordering: element-wise, then a shorter prefix sorts first. */
function compareArrays(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return Math.sign(a.length - b.length);
}

export function compareVersionKeys(a: VersionKey, b: VersionKey): number {
  return compareArrays(a.base, b.base) || Math.sign(a.revision - b.revision);
}

export function compareVersions(a: string, b: string): number {
  return compareVersionKeys(parseVersion(a), parseVersion(b));
}

/** Newest first. */
export function sortVersionsDesc(versions: string[]): string[] {
  return [...versions].sort((a, b) => compareVersions(b, a));
}
