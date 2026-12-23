import { objectStore } from "@/lib/object-store";
import { getVersionDetail, readVersionDocs } from "@/lib/registry";
import { docsUrl, errorResponse } from "@/lib/registry-api";
import { RegistryError } from "@/lib/registry-errors";

/**
 * GET /api/v1/plugs/{name}/versions/{version|latest}/docs — a version's docs
 * as JSON: `{name, version, title, summary, markdown, manifest, docs_sha256,
 * manifest_sha256}`. `markdown` is the README body without its frontmatter
 * (whose title and summary are returned separately); `docs_sha256` is the
 * sha256 of the whole README as published. Docs are immutable with their
 * version, so an exact version is cached as immutable; `latest` redirects to
 * it. A version published without docs answers 404 `no_docs`.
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
          Location: docsUrl(
            new URL(request.url).origin,
            plug.name,
            row.version,
          ),
          "Cache-Control": "public, max-age=0, s-maxage=60",
          "X-Plug-Version": row.version,
        },
      });
    }
    const docs = await readVersionDocs(objectStore(), plug, row);
    if (!docs) {
      throw new RegistryError(
        404,
        "no_docs",
        `${plug.name} ${row.version} was published without docs`,
      );
    }
    return Response.json(
      {
        name: plug.name,
        version: row.version,
        title: docs.title,
        summary: docs.summary,
        markdown: docs.markdown,
        manifest: docs.manifest,
        docs_sha256: docs.docsSha256,
        manifest_sha256: docs.manifestSha256,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=31536000, immutable",
          ETag: `"${docs.docsSha256}"`,
          "X-Plug-Version": row.version,
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
