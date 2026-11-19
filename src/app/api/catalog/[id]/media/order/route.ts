import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { itemExists, listMedia, MediaError, reorderMedia } from "@/server/catalog/media";
import { toMediaDto } from "@/server/catalog/media-dto";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ ids: z.array(z.string().min(1)).max(50) });

/** Reordena la multimedia: `ids` es el orden nuevo completo. El primero es el que lleva la ficha. */
export const PUT = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  if (!(await itemExists(session.organizationId, id))) return apiError(404, "not_found", "Artículo no encontrado");
  try {
    await reorderMedia(session.organizationId, id, body.data.ids);
  } catch (err) {
    if (err instanceof MediaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
  const rows = await listMedia(session.organizationId, id);
  return Response.json({ media: rows.map((r) => toMediaDto(id, r)) });
});
