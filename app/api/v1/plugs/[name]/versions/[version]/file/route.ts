import { objectStore } from "@/lib/object-store";
import { getVersionDetail, readVersionFile } from "@/lib/registry";
import { errorResponse, fileUrl } from "@/lib/registry-api";

/**
 * GET /api/v1/plugs/{name}/versions/{version|latest}/file — the plug file
 * itself, served from this origin (not redirected to object storage, whose
 * host corporate proxies often block). A published version never changes, so
 * an exact version is cached as immutable; `latest` redirects to it.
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
          Location: fileUrl(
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
    return new Response(Buffer.from(body), {
      headers: {
        // Inline plain text, not an attachment: proxies sandbox "file
        // downloads" (clients should prefer the JSON /source endpoint).
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `inline; filename="${plug.name}.py"`,
        "Cache-Control": "public, max-age=31536000, immutable",
        ETag: `"${row.sha256}"`,
        "X-Plug-Version": row.version,
        "X-Plug-Sha256": row.sha256,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
