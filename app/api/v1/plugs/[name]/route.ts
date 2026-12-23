import { getPlugDetail } from "@/lib/registry";
import {
  errorResponse,
  publicJson,
  serializeVersionList,
} from "@/lib/registry-api";

/** GET /api/v1/plugs/{name} — a plug and its installable versions, newest first. */
export async function GET(
  request: Request,
  ctx: { params: Promise<{ name: string }> },
) {
  try {
    const { name } = await ctx.params;
    const url = new URL(request.url);
    const { plug, versions, latestVersion } = await getPlugDetail(
      name,
      url.searchParams.get("include_yanked") === "1",
    );
    return publicJson({
      name: plug.name,
      type: plug.type,
      description: plug.description,
      commands: plug.commands,
      latest_version: latestVersion,
      updated_at: new Date(plug.updated_at).toISOString(),
      versions: serializeVersionList(url.origin, plug, versions),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
