import { revalidatePath } from "next/cache";
import { objectStore } from "@/lib/object-store";
import { getPlugDetail, publishVersion } from "@/lib/registry";
import {
  errorResponse,
  parseUpload,
  publicJson,
  serializeVersion,
  serializeVersionList,
  withClientAuth,
} from "@/lib/registry-api";

type Ctx = { params: Promise<{ name: string }> };

/** GET /api/v1/plugs/{name}/versions — installable versions, newest first. */
export async function GET(request: Request, ctx: Ctx) {
  try {
    const { name } = await ctx.params;
    const url = new URL(request.url);
    const { plug, versions, latestVersion } = await getPlugDetail(
      name,
      url.searchParams.get("include_yanked") === "1",
    );
    return publicJson({
      name: plug.name,
      latest_version: latestVersion,
      versions: serializeVersionList(url.origin, plug, versions),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * POST /api/v1/plugs/{name}/versions — publish a version (private).
 * Auth: HTTP Basic client_id:client_secret (an API client from /ap/clients).
 * Body: multipart/form-data — version, type, description, commands, file,
 * optional sha256, optional backfill=true (publish a version below the
 * newest; never changes latest), optional docs (README.md) + manifest
 * (manifest.json). 201 published · 200 identical version already published ·
 * 400 invalid · 401 bad credentials · 409 changed or lower version · 429.
 */
export async function POST(request: Request, ctx: Ctx) {
  const { name } = await ctx.params;
  return withClientAuth(request, "version.publish", async (client) => {
    client.audit.target = name;
    const { fields, file, docs } = await parseUpload(name, request);
    client.audit.target = `${name}@${fields.version}`;
    const result = await publishVersion(
      objectStore(),
      name,
      fields,
      file,
      client.client.id,
      docs,
    );
    if (result.status === "created") revalidatePlugPages(name, fields.version);
    client.audit.metadata = {
      result: result.status,
      backfill: fields.backfill,
      sha256: result.version.sha256,
      docs_sha256: result.version.docs_sha256,
      size: result.version.size_bytes,
    };
    return Response.json(
      {
        status: result.status,
        ...serializeVersion(
          new URL(request.url).origin,
          result.plug,
          result.version,
        ),
      },
      { status: result.status === "created" ? 201 : 200 },
    );
  });
}

/** Refresh the docs site's ISR pages for a plug after a new version. */
function revalidatePlugPages(name: string, version: string) {
  try {
    revalidatePath("/docs/plugs");
    revalidatePath(`/docs/plugs/${name}`);
    revalidatePath(`/docs/plugs/${name}/${version}`);
  } catch (error) {
    // Outside a Next request (tests) there is no cache to revalidate; the
    // pages' time-based revalidation still catches up. Never fail a publish.
    console.warn("revalidatePath failed:", error);
  }
}
