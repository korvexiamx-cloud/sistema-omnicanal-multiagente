import { apiError, withCapability, withPage } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { listMedia, removeMedia } from "@/server/catalog/media";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; mediaId: string }> };

/** El archivo. Ruta autenticada: es dato del negocio, no pública. */
export const GET = withPage("catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id, mediaId } = await ctx.params;
  const row = (await listMedia(session.organizationId, id)).find((r) => r.id === mediaId);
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

export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id, mediaId } = await ctx.params;
  if (!(await removeMedia(session.organizationId, id, mediaId))) return apiError(404, "not_found", "Archivo no encontrado");
  return Response.json({ ok: true });
});
