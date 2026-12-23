/**
 * Browser download of a plug version — the same path the fin CLI takes:
 * read the version's source from the registry's JSON endpoint
 * (`/api/v1/plugs/{name}/versions/{version}/source`), check it against its
 * published sha256, then save it as `<name>.py`.
 *
 * Plain file downloads (`/file`, or `/download`'s redirect to object storage)
 * are held back or blocked by TLS-inspecting proxies such as Zscaler; API
 * JSON passes straight through, and the file is assembled locally.
 */

export function sourceApiUrl(name: string, version: string): string {
  return `/api/v1/plugs/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}/source`;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** The verified source of a plug version; throws with a readable message. */
export async function fetchPlugSource(
  name: string,
  version: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ version: string; source: string }> {
  const res = await fetchImpl(sourceApiUrl(name, version), {
    headers: { Accept: "application/json" },
  });
  const body = (await res.json().catch(() => null)) as {
    version?: string;
    sha256?: string;
    source?: string;
    error?: { message?: string };
  } | null;
  if (!res.ok || !body) {
    throw new Error(
      body?.error?.message ?? `Download failed (HTTP ${res.status})`,
    );
  }
  if (typeof body.source !== "string" || !body.sha256) {
    throw new Error("The registry returned no source");
  }
  const actual = await sha256Hex(new TextEncoder().encode(body.source));
  if (actual !== body.sha256) {
    throw new Error("The download is corrupt (sha256 mismatch)");
  }
  return { version: body.version ?? version, source: body.source };
}

/** Fetch, verify, and save a plug version as `<name>.py`. */
export async function downloadPlugVersion(
  name: string,
  version: string,
): Promise<void> {
  const { source } = await fetchPlugSource(name, version);
  const url = URL.createObjectURL(
    new Blob([source], { type: "text/x-python;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.py`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
