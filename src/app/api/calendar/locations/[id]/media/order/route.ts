import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { listLocationMedia, MediaError, reorderLocationMedia, toLocationMediaDto } from "@/server/agenda/location-media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ ids: z.array(z.string().min(1)).max(50) });

/** Cambia el orden de los archivos (el primero es el principal). */
export const PUT = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    await reorderLocationMedia(session.organizationId, id, body.data.ids);
  } catch (err) {
    if (err instanceof MediaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
  const rows = await listLocationMedia(session.organizationId, id);
  return Response.json({ media: rows.map((r) => toLocationMediaDto(id, r)) });
});
