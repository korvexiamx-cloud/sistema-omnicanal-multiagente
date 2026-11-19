import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { deleteService, updateService } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  durationMinutes: z.number().int().min(5).max(600).optional(),
  professionalIds: z.array(z.string().min(1)).max(100).optional(),
  active: z.boolean().optional(),
  /** Minutos que suma cada persona después de la primera (0 = el grupo no alarga la cita). */
  extraMinutesPerPerson: z.number().int().min(0).max(600).optional(),
  /** true = el monto se multiplica por las personas. */
  pricePerPerson: z.boolean().optional(),
});

export const PATCH = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const updated = await updateService(session.organizationId, id, body.data);
  if (!updated) return apiError(404, "not_found", "Servicio no encontrado");
  return Response.json({ service: updated });
});

/** Las citas ya agendadas conservan el nombre del servicio con que nacieron. */
export const DELETE = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  if (!(await deleteService(session.organizationId, id))) {
    return apiError(404, "not_found", "Servicio no encontrado");
  }
  return Response.json({ deleted: true });
});
