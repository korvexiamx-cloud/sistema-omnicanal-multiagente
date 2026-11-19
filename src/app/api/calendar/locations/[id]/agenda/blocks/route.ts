import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { BLOCK_MAX_DAYS } from "@/lib/pro-agenda";
import { addDaysISO, zonedWallClockToUtc } from "@/lib/time/slots";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { getSettings } from "@/server/agenda/settings";
import { BookingError, createBlock } from "@/server/agenda/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^\d{2}:\d{2}$/;

const bodySchema = z.object({
  fromDay: z.string().regex(ISO_DATE),
  toDay: z.string().regex(ISO_DATE),
  /** Sin horas = todo el día. */
  startTime: z.string().regex(HHMM).optional(),
  endTime: z.string().regex(HHMM).optional(),
  notes: z.string().trim().max(200).nullish(),
});

/** Cierra UN lugar (mantenimiento, evento privado, vacaciones del local). Las citas ya agendadas no se cancelan. */
export const POST = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const d = body.data;
  if (d.toDay < d.fromDay) return apiError(422, "invalid_range", "La fecha final no puede ser antes de la inicial.");
  const tz = (await getSettings(session.organizationId)).timezone;
  const allDay = !d.startTime && !d.endTime;
  const start = zonedWallClockToUtc(d.fromDay, allDay ? "00:00" : (d.startTime ?? "00:00"), tz);
  const end = allDay
    ? zonedWallClockToUtc(addDaysISO(d.toDay, 1), "00:00", tz)
    : zonedWallClockToUtc(d.toDay, d.endTime ?? "23:59", tz);
  if (!start || !end || end <= start) return apiError(422, "invalid_range", "El rango no es válido.");
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (minutes > BLOCK_MAX_DAYS * 24 * 60) {
    return apiError(422, "invalid_range", `Un cierre puede durar como máximo ${BLOCK_MAX_DAYS} días.`);
  }
  try {
    const block = await createBlock({
      organizationId: session.organizationId,
      startUtc: start.toISOString(),
      durationMinutes: minutes,
      notes: d.notes ?? null,
      locationId: id,
    });
    return Response.json({ block: { id: block.id } }, { status: 201 });
  } catch (err) {
    if (err instanceof BookingError) return apiError(err.code === "not_found" ? 404 : 409, err.code, err.message);
    throw err;
  }
});
