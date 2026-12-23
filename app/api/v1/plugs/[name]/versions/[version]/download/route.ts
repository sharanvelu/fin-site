import { objectStore } from "@/lib/object-store";
import { getVersionDetail } from "@/lib/registry";
import { errorResponse } from "@/lib/registry-api";
import { registryLimits } from "@/lib/registry-limits";

/**
 * GET /api/v1/plugs/{name}/versions/{version|latest}/download — 302 to a
 * short-lived presigned URL of the plug file. X-Plug-Sha256 lets clients
 * verify the download.
 */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/v1/plugs/[name]/versions/[version]/download">,
) {
  try {
    const { name, version } = await ctx.params;
    const { plug, version: row } = await getVersionDetail(name, version);
    const url = await objectStore().presignGet(
      row.object_key,
      registryLimits.downloadUrlTtl(),
      `${plug.name}.py`,
    );
    return new Response(null, {
      status: 302,
      headers: {
        Location: url,
        "Cache-Control": "no-store",
        "X-Plug-Version": row.version,
        "X-Plug-Sha256": row.sha256,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
