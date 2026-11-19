import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { getItemParty, setItemParty } from "@/server/catalog/party";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Cómo cambia la cita cuando van varias personas (minutos extra y cobro por persona). null = el artículo no se agenda. */
export const GET = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  return Response.json({ party: await getItemParty(session.organizationId, id) });
});

const putSchema = z.object({
  /** Minutos que suma cada persona después de la primera (0 = el grupo no alarga la cita). */
  extraMinutesPerPerson: z.number().int().min(0).max(600).optional(),
  /** true = el monto se multiplica por las personas. */
  pricePerPerson: z.boolean().optional(),
});

export const PUT = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const party = await setItemParty(session.organizationId, id, body.data);
  if (!party) return apiError(404, "not_found", "Artículo no encontrado o no se agenda con cita");
  return Response.json({ party });
});
