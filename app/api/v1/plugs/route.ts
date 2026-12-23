import { isPlugType } from "@/lib/plug-registry";
import {
  errorResponse,
  publicJson,
  serializeSummary,
} from "@/lib/registry-api";
import { listInstallablePlugs } from "@/lib/registry-store";

/** GET /api/v1/plugs?q=&type= — installable plugs (fin plugs search). */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const type = params.get("type")?.toUpperCase();
    const plugs = await listInstallablePlugs({
      q: params.get("q"),
      type: isPlugType(type) ? type : null,
    });
    return publicJson({ plugs: plugs.map(serializeSummary) });
  } catch (error) {
    return errorResponse(error);
  }
}
