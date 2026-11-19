import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { partsInTz } from "@/lib/time/slots";
import { getSettings } from "@/server/agenda/settings";

/** 015 — Listado de citas para la UI, con la hora en la zona del negocio. */

type BookingListItem = {
  id: string;
  kind: "session" | "block";
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  source: "manual" | "ai";
  scheduledAtUtc: string;
  durationMinutes: number;
  date: string;
  time: string;
  weekday: string;
  /** YYYY-MM-DD y minutos desde medianoche, ambos en la zona del negocio (para dibujar el calendario). */
  dayKey: string;
  startMinutes: number;
  contact: { id: string; name: string } | null;
  conversationId: string | null;
  /** Con qué conector nació la entrega de esta cita. */
  connector: string | null;
  meetingLink: string | null;
  /** El proveedor falló al crear la reunión: se puede reintentar. */
  linkPending: boolean;
  isTest: boolean;
  notes: string | null;
  /** Personas que van en la cita (quien agenda cuenta como 1) y sus nombres. */
  partySize: number;
  companions: string | null;
  /** Qué es y quién atiende (null si la agenda no usa servicios/profesionales). */
  serviceName: string | null;
  professional: { id: string; name: string } | null;
  /** Si es una reserva de un LUGAR (salón, sala…): cuál. */
  location: { id: string; name: string } | null;
};

export async function listBookings(
  organizationId: string
): Promise<BookingListItem[]> {
  const db = getDb();
  const settings = await getSettings(organizationId);

  const rows = await db
    .select({
      booking: schema.booking,
      contactId: schema.contact.id,
      contactName: schema.contact.name,
      professionalName: schema.agendaProfessional.name,
      locationName: schema.agendaLocation.name,
    })
    .from(schema.booking)
    .leftJoin(
      schema.contact,
      and(eq(schema.booking.contactId, schema.contact.id), eq(schema.contact.organizationId, organizationId))
    )
    .leftJoin(
      schema.agendaProfessional,
      and(
        eq(schema.booking.professionalId, schema.agendaProfessional.id),
        eq(schema.agendaProfessional.organizationId, organizationId)
      )
    )
    .leftJoin(
      schema.agendaLocation,
      and(eq(schema.booking.locationId, schema.agendaLocation.id), eq(schema.agendaLocation.organizationId, organizationId))
    )
    .where(scoped(schema.booking.organizationId, organizationId))
    .orderBy(desc(schema.booking.scheduledAt))
    .limit(1000);

  return rows.map((r) => {
    const scheduledAtUtc = r.booking.scheduledAt.toISOString();
    const parts = partsInTz(scheduledAtUtc, settings.timezone);
    const [hh = 0, mm = 0] = parts.time.split(":").map(Number);
    const dayKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: settings.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(r.booking.scheduledAt);
    return {
      id: r.booking.id,
      kind: r.booking.kind,
      status: r.booking.status,
      source: r.booking.source,
      scheduledAtUtc,
      durationMinutes: r.booking.durationMinutes,
      date: parts.date,
      time: parts.time,
      weekday: parts.weekday,
      dayKey,
      startMinutes: (hh % 24) * 60 + mm,
      contact: r.contactId
        ? { id: r.contactId, name: r.contactName ?? "" }
        : null,
      conversationId: r.booking.conversationId,
      connector: r.booking.connector,
      meetingLink: r.booking.meetingLink,
      linkPending: r.booking.linkPending,
      isTest: r.booking.isTest,
      notes: r.booking.notes,
      partySize: r.booking.partySize,
      companions: r.booking.companions,
      serviceName: r.booking.serviceName,
      professional:
        r.booking.professionalId && r.professionalName
          ? { id: r.booking.professionalId, name: r.professionalName }
          : null,
      location:
        r.booking.locationId && r.locationName
          ? { id: r.booking.locationId, name: r.locationName }
          : null,
    };
  });
}
