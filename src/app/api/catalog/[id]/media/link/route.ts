import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { addMedia, downloadFromLink, itemExists, MediaError, prepareMedia } from "@/server/catalog/media";
import { toMediaDto } from "@/server/catalog/media-dto";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ url: z.string().trim().url().max(2000) });

/**
 * Agrega una imagen o video a partir de un ENLACE directo. El archivo se
 * descarga y se guarda en el almacenamiento propio (un enlace externo caduca o
 * se rompe, y de todos modos hay que mandar el archivo por el canal).
 */
export const POST = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  if (!(await itemExists(session.organizationId, id))) return apiError(404, "not_found", "Artículo no encontrado");
  try {
    const raw = await downloadFromLink(body.data.url);
    const file = await prepareMedia(raw);
    const row = await addMedia(session.organizationId, id, file, { source: "link", sourceUrl: body.data.url });
    return Response.json({ media: toMediaDto(id, row) }, { status: 201 });
  } catch (err) {
    if (err instanceof MediaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
});
