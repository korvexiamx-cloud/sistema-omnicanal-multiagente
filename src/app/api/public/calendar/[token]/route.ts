import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { buildBookingIcs } from "@/lib/ics";
import { verifyCalendarToken } from "@/lib/calendar-link";
import { getProfessional, listLocations } from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

/**
 * «Agregar a mi calendario»: el archivo .ics de UNA cita. Sin sesión (lo abre el cliente desde WhatsApp); la firma HMAC
 * del enlace atada al id de la cita es la única llave: sin firma válida, 404 (nunca se revela si la cita existe).
 * Refleja SIEMPRE el estado actual: si la cita se movió el evento sale con la hora nueva (mismo UID, SEQUENCE mayor) y
 * si se canceló sale cancelado, así que volver a abrir el mismo enlace actualiza el calendario del cliente.
 */
export const GET = async (_req: Request, ctx: Params) => {
  const { token } = await ctx.params;
  const bookingId = verifyCalendarToken(token);
  if (!bookingId) return new Response("not found", { status: 404 });

  const db = getDb();
  const row = (await db.select().from(schema.booking).where(eq(schema.booking.id, bookingId)).limit(1))[0];
  // Los bloqueos manuales no son citas de un cliente.
  if (!row || row.kind !== "session") return new Response("not found", { status: 404 });

  const org = (
    await db.select({ name: schema.organization.name }).from(schema.organization).where(eq(schema.organization.id, row.organizationId)).limit(1)
  )[0];
  const professional = row.professionalId
    ? await getProfessional(row.organizationId, row.professionalId).catch(() => null)
    : null;
  const locationId = row.locationId ?? professional?.locationId ?? null;
  const location = locationId
    ? ((await listLocations(row.organizationId).catch(() => [])).find((l) => l.id === locationId) ?? null)
    : null;

  const business = org?.name?.trim() || "Cita";
  const service = row.locationId ? location?.name : row.serviceName;
  const summary = service ? `${service} — ${business}` : `Cita — ${business}`;
  const description = [
    professional?.name ? `Te atiende: ${professional.name}` : null,
    row.meetingLink ? `Enlace de la reunión: ${row.meetingLink}` : null,
    location?.address ? `Dirección: ${location.address}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const ics = buildBookingIcs({
    bookingId: row.id,
    uidDomain: new URL(getEnv().APP_BASE_URL).hostname,
    startUtc: row.scheduledAt,
    durationMinutes: row.durationMinutes,
    summary,
    description,
    location: row.meetingLink ?? ([location?.name, location?.address].filter(Boolean).join(", ") || null),
    url: row.meetingLink,
    cancelled: row.status === "cancelada",
    updatedAt: row.updatedAt,
    // Las alarmas que el negocio eligió (Ajustes → Agenda); por defecto, 1 día y 30 min antes.
    alarmsMinutesBefore: (await getSettings(row.organizationId)).calendarAlarms,
  });

  return new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="cita.ics"',
      "cache-control": "private, no-store",
    },
  });
};
