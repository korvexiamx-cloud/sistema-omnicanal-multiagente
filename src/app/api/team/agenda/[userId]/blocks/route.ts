import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { BLOCK_MAX_DAYS } from "@/lib/pro-agenda";
import { addDaysISO, zonedWallClockToUtc } from "@/lib/time/slots";
import { canEditProfessionalAgenda } from "@/server/agenda/access";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { findBlockConflicts } from "@/server/agenda/pro-agenda";
import { ensureMemberProfiles, listProfessionals } from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";
import { BookingError, createBlock } from "@/server/agenda/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string }> };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^\d{2}:\d{2}$/;

const schemaBody = z.object({
  /** Primer y último día (YYYY-MM-DD), inclusive, en la zona del negocio. */
  fromDay: z.string().regex(ISO_DATE),
  toDay: z.string().regex(ISO_DATE),
  /** Sin horas = todo el día. */
  startTime: z.string().regex(HHMM).optional(),
  endTime: z.string().regex(HHMM).optional(),
  notes: z.string().trim().max(200).nullish(),
  confirm: z.boolean().optional(),
});

/**
 * Días bloqueados, vacaciones y excepciones por fecha de UNA persona: un
 * bloqueo con su `professionalId` (solo ella deja de tener huecos). Si el
 * rango cae sobre citas ya agendadas se avisa con la lista y no se crea hasta
 * confirmar; las citas nunca se borran.
 */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { userId } = await ctx.params;
  await ensureMemberProfiles(session.organizationId);
  const pro = (await listProfessionals(session.organizationId)).find((p) => p.userId === userId);
  if (!pro) return apiError(404, "not_found", "Miembro no encontrado");
  if (!(await canEditProfessionalAgenda(session, pro.id))) {
    return apiError(403, "forbidden", "Solo puedes editar tu propia agenda.");
  }
  const body = await parseBody(req, schemaBody);
  if (!body.ok) return body.response;
  const d = body.data;
  if (d.toDay < d.fromDay) return apiError(422, "invalid_range", "La fecha final no puede ser antes de la inicial.");
  const settings = await getSettings(session.organizationId);
  const tz = settings.timezone;

  const allDay = !d.startTime && !d.endTime;
  const start = zonedWallClockToUtc(d.fromDay, allDay ? "00:00" : (d.startTime ?? "00:00"), tz);
  const end = allDay
    ? zonedWallClockToUtc(addDaysISO(d.toDay, 1), "00:00", tz)
    : zonedWallClockToUtc(d.toDay, d.endTime ?? "23:59", tz);
  if (!start || !end || end <= start) return apiError(422, "invalid_range", "El rango no es válido.");
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (minutes > BLOCK_MAX_DAYS * 24 * 60) {
    return apiError(422, "invalid_range", `Un bloqueo puede durar como máximo ${BLOCK_MAX_DAYS} días.`);
  }

  if (!d.confirm) {
    const conflicts = await findBlockConflicts(session.organizationId, pro.id, start, end);
    if (conflicts.length > 0) {
      return Response.json(
        {
          error: {
            code: "booking_conflicts",
            message: `Este bloqueo cae sobre ${conflicts.length} cita(s) agendada(s). No se cancelan; confirma para bloquear igual.`,
          },
          conflicts,
        },
        { status: 409 }
      );
    }
  }
  try {
    const block = await createBlock({
      organizationId: session.organizationId,
      startUtc: start.toISOString(),
      durationMinutes: minutes,
      notes: d.notes ?? null,
      professionalId: pro.id,
    });
    return Response.json({ block: { id: block.id } }, { status: 201 });
  } catch (err) {
    if (err instanceof BookingError) return apiError(409, err.code, err.message);
    throw err;
  }
});
