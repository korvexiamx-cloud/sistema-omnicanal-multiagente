import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { addDaysISO, todayInTz } from "@/lib/time/slots";
import { extraHoursInputSchema } from "@/lib/extra-hours";
import { canManageProfessional } from "@/server/agenda/access";
import { createExtraHours, ExtraHoursError, listExtraHours } from "@/server/agenda/extra-hours";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Horario extra por fecha, para dibujarlo en el calendario. Por defecto: desde ayer y un año hacia adelante. */
export const GET = withPage("bookings", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const settings = await getSettings(session.organizationId);
  const today = todayInTz(new Date(), settings.timezone);
  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const extraHours = await listExtraHours(session.organizationId, {
    fromDay: from && ISO_DAY.test(from) ? from : addDaysISO(today, -1),
    toDay: to && ISO_DAY.test(to) ? to : addDaysISO(today, 365),
  });
  return Response.json({ extraHours });
});

/**
 * Abre horario extra: de una persona (cada quien el suyo; propietario y administradores el de todos), de un lugar o de
 * todo el negocio (solo quien puede editar la agenda de otros).
 */
export const POST = withCapability("agenda_edit", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, extraHoursInputSchema);
  if (!body.ok) return body.response;
  const d = body.data;
  const allowed = await canManageProfessional(session, d.locationId ? null : d.professionalId ?? null);
  if (!allowed) {
    return apiError(
      403,
      "forbidden",
      d.professionalId ? "Solo puedes abrir horario en tu propia agenda" : "Solo el propietario o un administrador puede abrir horario de un lugar o de todo el negocio"
    );
  }
  try {
    const rows = await createExtraHours(session.organizationId, d, session.userId);
    return Response.json({ extraHours: rows }, { status: 201 });
  } catch (err) {
    if (err instanceof ExtraHoursError) return apiError(err.code === "not_found" ? 404 : 422, err.code, err.message);
    throw err;
  }
});
