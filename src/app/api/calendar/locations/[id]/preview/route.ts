import { apiError, withCapability } from "@/lib/api";
import { isChannel, type Channel } from "@/lib/channels";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { previewLocation } from "@/server/inbox/send-preview";
import { ShareError } from "@/server/inbox/share";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Cómo se vería este lugar al mandarlo a un cliente (el agente o «Compartir» en la Bandeja), desde la pantalla de
 * Ubicaciones: el MISMO texto y la misma foto que el envío, por el canal que se pida. No envía nada.
 */
export const GET = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const asked = new URL(req.url).searchParams.get("channel") ?? "whatsapp";
  const channel: Channel = isChannel(asked) ? asked : "whatsapp";
  try {
    const preview = await previewLocation({
      organizationId: session.organizationId,
      channel,
      locationId: id,
      filesFrom: "settings",
    });
    return Response.json({ preview });
  } catch (err) {
    if (err instanceof ShareError) return apiError(err.status, "not_found", err.message);
    throw err;
  }
});
