/**
 * Data for the docs site's plug pages (/docs/plugs/<name>[/<version>]),
 * read straight from the registry (server-only). Pages are ISR: rendered on
 * first request, revalidated every few minutes and on every publish — the
 * build itself never touches the database.
 */
import { cache } from "react";
import { objectStore } from "./object-store";
import { getPlugDetail, readVersionDocs, type VersionDocs } from "./registry";
import { RegistryError } from "./registry-errors";
import type { PlugRow, VersionRow } from "./registry-store";

export type PlugPageData = {
  plug: PlugRow;
  /** The version being shown. */
  version: VersionRow;
  latestVersion: string | null;
  /** Installable versions, newest first (plus the shown one if yanked). */
  versions: { version: string; yanked: boolean }[];
  /** The docs rendered: the shown version's, or the nearest newer one's. */
  docs: VersionDocs | null;
  /** Set when `docs` come from another version than the one shown. */
  docsVersion: string | null;
};

/**
 * Everything a plug page renders, or null when the plug or version does not
 * exist (the page answers 404). `version` is an exact version or "latest".
 */
export const loadPlugPage = cache(
  async (name: string, version: string): Promise<PlugPageData | null> => {
    let detail;
    try {
      detail = await getPlugDetail(name, true);
    } catch (error) {
      if (error instanceof RegistryError && error.status === 404) return null;
      throw error;
    }
    const { plug, versions, latestVersion } = detail;
    const wanted = version === "latest" ? latestVersion : version;
    const index = versions.findIndex((v) => v.version === wanted);
    if (wanted === null || index < 0) return null;
    const row = versions[index];

    const store = objectStore();
    let docs: VersionDocs | null = null;
    let docsVersion: string | null = null;
    if (row.docs_sha256) {
      docs = await readVersionDocs(store, plug, row);
    } else {
      // Nearest newer version that carries docs.
      for (let i = index - 1; i >= 0; i--) {
        if (versions[i].docs_sha256) {
          docs = await readVersionDocs(store, plug, versions[i]);
          docsVersion = versions[i].version;
          break;
        }
      }
    }

    return {
      plug,
      version: row,
      latestVersion,
      versions: versions
        .filter((v) => !v.yanked_at || v.version === row.version)
        .map((v) => ({ version: v.version, yanked: v.yanked_at !== null })),
      docs,
      docsVersion,
    };
  },
);
