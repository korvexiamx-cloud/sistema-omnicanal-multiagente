import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { getItemTeam, setItemTeam } from "@/server/catalog/team";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Quién del equipo atiende este artículo (vacío = todo el equipo). */
export const GET = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  return Response.json(await getItemTeam(session.organizationId, id));
});

const putSchema = z.object({
  /** null o [] = todo el equipo. */
  professionalIds: z.array(z.string().min(1)).max(200).nullable(),
});

export const PUT = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const team = await setItemTeam(session.organizationId, id, body.data.professionalIds);
  if (!team) return apiError(404, "not_found", "Artículo no encontrado");
  return Response.json(team);
});
