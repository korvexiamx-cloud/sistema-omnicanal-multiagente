import { apiError, withCapability } from "@/lib/api";
import { agendaEnabled } from "@/server/agenda/flag";
import { listLocationMedia } from "@/server/agenda/location-media";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** La foto de un lugar para la VISTA PREVIA de «Compartir» (basta el permiso de contestar mensajes). */
export const GET = withCapability("messages", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return apiError(404, "not_found", "Archivo no encontrado");
  const { id } = await ctx.params;
  const photo = (await listLocationMedia(session.organizationId, id).catch(() => [])).find((m) => m.kind === "image");
  if (!photo) return apiError(404, "not_found", "Archivo no encontrado");
  try {
    const buf = await readMediaFile(session.organizationId, photo.assetId);
    return new Response(new Uint8Array(buf), {
      headers: { "content-type": photo.mime, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300" },
    });
  } catch {
    return apiError(404, "not_found", "Archivo no encontrado");
  }
});
