import { objectStore } from "@/lib/object-store";
import { getVersionDetail, readVersionFile } from "@/lib/registry";
import { errorResponse, sourceUrl } from "@/lib/registry-api";

/**
 * GET /api/v1/plugs/{name}/versions/{version|latest}/source — the plug's
 * source inside a JSON document: `{name, version, sha256, size, source}`.
 *
 * What the fin CLI installs from. TLS-inspecting proxies (e.g. Zscaler's
 * Cloud Sandbox) hold back *file downloads* such as a `.py` script for
 * minutes of analysis, but pass API JSON straight through. A published
 * version never changes, so an exact version is cached as immutable;
 * `latest` redirects to it.
 */
export async function GET(
  request: Request,
  ctx: { params: Promise<{ name: string; version: string }> },
) {
  try {
    const { name, version } = await ctx.params;
    const { plug, version: row } = await getVersionDetail(name, version);
    if (version === "latest") {
      return new Response(null, {
        status: 302,
        headers: {
          Location: sourceUrl(
            new URL(request.url).origin,
            plug.name,
            row.version,
          ),
          "Cache-Control": "public, max-age=0, s-maxage=60",
          "X-Plug-Version": row.version,
        },
      });
    }
    const body = await readVersionFile(objectStore(), plug, row);
    return Response.json(
      {
        name: plug.name,
        version: row.version,
        sha256: row.sha256,
        size: row.size_bytes,
        source: new TextDecoder("utf-8").decode(body),
      },
      {
        headers: {
          "Cache-Control": "public, max-age=31536000, immutable",
          ETag: `"${row.sha256}"`,
          "X-Plug-Version": row.version,
          "X-Plug-Sha256": row.sha256,
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
