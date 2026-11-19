import { apiError, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { listLocationMedia, removeLocationMedia } from "@/server/agenda/location-media";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; mediaId: string }> };

/** El archivo. Ruta autenticada: es dato del negocio, no pública. */
export const GET = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id, mediaId } = await ctx.params;
  const row = (await listLocationMedia(session.organizationId, id)).find((r) => r.id === mediaId);
  if (!row) return apiError(404, "not_found", "Archivo no encontrado");
  try {
    const buf = await readMediaFile(session.organizationId, row.assetId);
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": row.mime,
        "x-content-type-options": "nosniff",
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    return apiError(404, "not_found", "Archivo no encontrado");
  }
});

export const DELETE = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id, mediaId } = await ctx.params;
  if (!(await removeLocationMedia(session.organizationId, id, mediaId))) return apiError(404, "not_found", "Archivo no encontrado");
  return Response.json({ ok: true });
});
