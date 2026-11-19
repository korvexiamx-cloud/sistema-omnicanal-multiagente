import { apiError, withCapability } from "@/lib/api";
import { canManageProfessional } from "@/server/agenda/access";
import { deleteExtraHours, getExtraHours } from "@/server/agenda/extra-hours";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Quita una franja de horario extra (las citas ya agendadas dentro de ella no se tocan). */
export const DELETE = withCapability("agenda_edit", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const row = await getExtraHours(session.organizationId, id);
  if (!row) return apiError(404, "not_found", "Horario extra no encontrado");
  if (!(await canManageProfessional(session, row.locationId ? null : row.professionalId))) {
    return apiError(403, "forbidden", "No puedes quitar este horario extra");
  }
  await deleteExtraHours(session.organizationId, id);
  return Response.json({ ok: true });
});
