import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { isManager } from "@/lib/roles";
import { holidaysBetween } from "@/lib/holidays";
import { addIsoDays } from "@/lib/time/block-days";
import { todayInTz } from "@/lib/time/slots";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { businessClosures, closeDays, reopenDay } from "@/server/agenda/closures";
import { getSettings } from "@/server/agenda/settings";
import { bookingErrorResponse } from "@/server/agenda/http";

export const dynamic = "force-dynamic";

/** Cuántos meses hacia adelante se muestran. */
const MONTHS_AHEAD = 15;

/** Festivos de los próximos meses y cuáles ya están cerrados en el calendario. */
export const GET = withCapability("agenda_edit", async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { timezone } = await getSettings(session.organizationId);
  const today = todayInTz(new Date(), timezone);
  const to = addIsoDays(today, MONTHS_AHEAD * 30);
  const closed = await businessClosures(session.organizationId, today, to, timezone);
  const holidays = holidaysBetween(today, to).map((h) => ({
    ...h,
    closed: closed.has(h.date),
  }));
  return Response.json({ holidays });
});

const postSchema = z.object({
  /** Días a cerrar (con el nombre que verá el equipo y el cliente). */
  close: z
    .array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().trim().min(1).max(100) }))
    .max(60)
    .optional(),
  /** Días a volver a abrir. */
  reopen: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60).optional(),
});

/** Cierra o reabre días enteros de todo el negocio. Solo propietario o administrador. */
export const POST = withCapability("agenda_edit", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!isManager(session.role)) {
    return apiError(403, "forbidden", "Solo el propietario o un administrador puede cerrar días del negocio");
  }
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  try {
    const { timezone } = await getSettings(session.organizationId);
    const closed = await closeDays(session.organizationId, body.data.close ?? [], timezone);
    const reopened: string[] = [];
    for (const day of body.data.reopen ?? []) {
      if (await reopenDay(session.organizationId, day, timezone)) reopened.push(day);
    }
    return Response.json({ closed, reopened });
  } catch (err) {
    return bookingErrorResponse(err);
  }
});
