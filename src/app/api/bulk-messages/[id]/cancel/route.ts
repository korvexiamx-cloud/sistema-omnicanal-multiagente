import { apiError, withCapability } from "@/lib/api";
import { cancelCampaign } from "@/server/bulk-messages/service";
import {
  mensajeriaMasivaDisabledResponse,
  mensajeriaMasivaEnabled,
} from "@/server/bulk-messages/flag";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Detiene una campaña EN CURSO: lo ya mandado queda mandado, lo pendiente no se toca. */
export const POST = withCapability("bulk_messages", async (session, _req: Request, ctx: Params) => {
  if (!mensajeriaMasivaEnabled()) return mensajeriaMasivaDisabledResponse();
  const { id } = await ctx.params;
  const cancelled = await cancelCampaign(session.organizationId, id);
  if (!cancelled) {
    return apiError(409, "not_running", "Esta campaña ya no está en curso");
  }
  return Response.json({ ok: true });
});
