import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { gcalConfigured } from "@/server/agenda/gcal/config";
import { beginConnect, safeBack } from "@/server/agenda/gcal/connect";
import { deleteLink, getLinkForLocation, toPublic } from "@/server/agenda/gcal/links";
import { listLocations } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function locationExists(orgId: string, id: string): Promise<boolean> {
  return (await listLocations(orgId)).some((l) => l.id === id);
}

/** Estado del Google Calendar de una ubicación (sala, salón, sucursal…). Nunca devuelve el token. */
export const GET = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  if (!(await locationExists(session.organizationId, id))) return apiError(404, "not_found", "Ubicación no encontrada");
  const link = await getLinkForLocation(session.organizationId, id);
  return Response.json({ configured: gcalConfigured(), link: link ? toPublic(link) : null });
});

const postSchema = z.object({ back: z.string().max(300).optional() });

export const POST = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!gcalConfigured()) return apiError(404, "not_configured", "Google Calendar no está configurado en esta instancia");
  const { id } = await ctx.params;
  if (!(await locationExists(session.organizationId, id))) return apiError(404, "not_found", "Ubicación no encontrada");
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const url = await beginConnect({ kind: "loc", id, back: safeBack(body.data.back) });
  return Response.json({ url });
});

export const DELETE = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const link = await getLinkForLocation(session.organizationId, id);
  if (link) await deleteLink(link);
  return Response.json({ ok: true });
});
