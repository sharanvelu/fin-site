import { getVersionDetail } from "@/lib/registry";
import {
  errorResponse,
  publicJson,
  serializeVersion,
} from "@/lib/registry-api";

/** GET /api/v1/plugs/{name}/versions/{version|latest} — one version + its download URL. */
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/plugs/[name]/versions/[version]">,
) {
  try {
    const { name, version } = await ctx.params;
    const result = await getVersionDetail(name, version);
    // "latest" moves; a published version's bytes never change (yank state may).
    return publicJson(
      serializeVersion(
        new URL(request.url).origin,
        result.plug,
        result.version,
      ),
      version === "latest" ? 60 : 300,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
