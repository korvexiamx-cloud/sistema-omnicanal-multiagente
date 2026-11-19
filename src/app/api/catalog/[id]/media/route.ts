import { apiError, withCapability, withPage } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { addMedia, itemExists, listMedia, MediaError, prepareMedia, readUploadBody } from "@/server/catalog/media";
import { toMediaDto } from "@/server/catalog/media-dto";

export const dynamic = "force-dynamic";
// Comprimir un video pesado puede tardar.
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

/** Multimedia del artículo (imágenes y videos, en orden). */
export const GET = withPage("catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  if (!(await itemExists(session.organizationId, id))) return apiError(404, "not_found", "Artículo no encontrado");
  const rows = await listMedia(session.organizationId, id);
  return Response.json({ media: rows.map((r) => toMediaDto(id, r)) });
});

/**
 * Agrega una imagen o un video. Cuerpo crudo (sin multipart), igual que la
 * foto y el video únicos de antes; el tipo sale de los BYTES y el video se
 * comprime siempre a lo que acepta WhatsApp.
 */
export const POST = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  if (!(await itemExists(session.organizationId, id))) return apiError(404, "not_found", "Artículo no encontrado");
  try {
    const file = await prepareMedia(await readUploadBody(req));
    const row = await addMedia(session.organizationId, id, file);
    return Response.json({ media: toMediaDto(id, row) }, { status: 201 });
  } catch (err) {
    if (err instanceof MediaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
});
