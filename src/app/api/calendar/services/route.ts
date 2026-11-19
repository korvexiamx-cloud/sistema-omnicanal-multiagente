import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { createService, listServices } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

/** Servicios agendables con su duración (limpieza 30 min, corte 45…). */
export const GET = withCapability("agenda_edit_others", async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  return Response.json({ services: await listServices(session.organizationId) });
});

const postSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Los servicios nacen de un artículo del Catálogo: de ahí sale la duración. */
  catalogItemId: z.string().min(1),
  /** Vacío = cualquier profesional. */
  professionalIds: z.array(z.string().min(1)).max(100).optional(),
});

export const POST = withCapability("agenda_edit_others", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const created = await createService(session.organizationId, body.data);
  if (!created) return apiError(409, "duplicate", "Ya existe un servicio con ese nombre");
  return Response.json({ service: created }, { status: 201 });
});
