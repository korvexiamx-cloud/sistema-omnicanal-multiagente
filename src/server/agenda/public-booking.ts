import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { addDaysISO, todayInTz } from "@/lib/time/slots";
import { calendarUrlFor } from "@/lib/calendar-link";
import { cleanText, generateLinkKey, isLinkKey, NAME_MAX, NOTES_MAX, phoneDigits } from "@/lib/public-booking";
import { computeAvailabilityFor } from "@/server/agenda/availability";
import { listProfessionals, listServices } from "@/server/agenda/resources";
import { BookingError, createSessionBooking } from "@/server/agenda/service";
import { getSettings } from "@/server/agenda/settings";
import { spreadByDay } from "@/server/agenda/spread";
import { findOrCreateWalkInContact, WalkInPhoneError } from "@/server/agenda/walk-in";

/**
 * Reserva pública en línea: el cliente agenda SOLO desde un enlace secreto, sin sesión.
 *
 * Reglas que este módulo hace cumplir (la página y la API solo lo traducen a HTTP):
 *  - Apagada de fábrica: sin fila en `public_booking_link` o con `enabled = false`, `getLinkByKey` devuelve null.
 *  - Reserva por la MISMA vía que el calendario del operador (`createSessionBooking`): disponibilidad real, descansos,
 *    Google Calendar y «una cita activa por contacto». Un hueco que se ocupó responde `slot_taken`, nunca duplica.
 *  - El cliente nunca ve datos de otros: solo servicios, personas y huecos libres.
 */

export type PublicLink = typeof schema.publicBookingLink.$inferSelect;

/** El enlace ENCENDIDO que corresponde a esta llave, o null (llave inválida, apagada o inexistente). */
export async function getLinkByKey(key: unknown): Promise<PublicLink | null> {
  if (!isLinkKey(key)) return null;
  const rows = await getDb().select().from(schema.publicBookingLink).where(eq(schema.publicBookingLink.linkKey, key)).limit(1);
  const row = rows[0];
  return row && row.enabled ? row : null;
}

/** El enlace del negocio (encendido o no), o null si nunca se creó. */
export async function getLinkForOrg(organizationId: string): Promise<PublicLink | null> {
  const rows = await getDb()
    .select()
    .from(schema.publicBookingLink)
    .where(eq(schema.publicBookingLink.organizationId, organizationId))
    .limit(1);
  return rows[0] ?? null;
}

/** Crea o actualiza el enlace del negocio. `rotate` cambia la llave (el enlace anterior deja de funcionar). */
export async function saveLinkForOrg(
  organizationId: string,
  input: { enabled?: boolean; title?: string; intro?: string; rotate?: boolean }
): Promise<PublicLink> {
  const db = getDb();
  const current = await getLinkForOrg(organizationId);
  const patch = {
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.title !== undefined ? { title: cleanText(input.title, 80) || "Agenda tu cita" } : {}),
    ...(input.intro !== undefined ? { intro: cleanText(input.intro, 300) } : {}),
  };
  if (!current) {
    const [created] = await db
      .insert(schema.publicBookingLink)
      .values({ id: newId("publicBookingLink"), organizationId, linkKey: generateLinkKey(), ...patch })
      .returning();
    return created!;
  }
  const [updated] = await db
    .update(schema.publicBookingLink)
    .set({ ...patch, ...(input.rotate ? { linkKey: generateLinkKey() } : {}), updatedAt: new Date() })
    .where(eq(schema.publicBookingLink.id, current.id))
    .returning();
  return updated!;
}

export type PublicOptions = {
  businessName: string;
  title: string;
  intro: string;
  timezone: string;
  services: { id: string; name: string; durationMinutes: number; professionalIds: string[] }[];
  professionals: { id: string; name: string; specialty: string | null }[];
};

/** Lo que la página pública muestra para elegir: nombre del negocio, servicios y personas activas. */
export async function publicOptions(link: PublicLink): Promise<PublicOptions> {
  const orgId = link.organizationId;
  const [orgRows, settings, services, pros] = await Promise.all([
    getDb().select({ name: schema.organization.name }).from(schema.organization).where(eq(schema.organization.id, orgId)).limit(1),
    getSettings(orgId),
    listServices(orgId, { onlyActive: true }),
    listProfessionals(orgId, { onlyActive: true }),
  ]);
  return {
    businessName: orgRows[0]?.name ?? "",
    title: link.title,
    intro: link.intro,
    timezone: settings.timezone,
    services: services.map((s) => ({
      id: s.id,
      name: s.name,
      durationMinutes: s.durationMinutes,
      professionalIds: s.professionalIds,
    })),
    professionals: pros.map((p) => ({ id: p.id, name: p.name, specialty: p.specialty ?? null })),
  };
}

export type PublicDay = { dayIso: string; dayLabel: string; slots: { startUtc: string; time: string }[] };

/** Días que se muestran de una vez: más allá, el cliente vuelve a consultar. */
const DAYS_SHOWN = 14;

/** PURA: ¿`dayIso` cae dentro de los próximos `days` días (hoy incluido) en la zona del negocio? */
export function withinDays(dayIso: string, days: number, timezone: string, now: Date): boolean {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const diff = (Date.parse(`${dayIso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return diff >= 0 && diff < days;
}

/** Los huecos libres de los próximos días, agrupados por día, para el servicio y la persona elegidos. */
export async function publicSlots(
  link: PublicLink,
  pick: { serviceId?: string | null; professionalId?: string | null },
  now: Date = new Date()
): Promise<PublicDay[]> {
  const orgId = link.organizationId;
  const [settings, services] = await Promise.all([getSettings(orgId), listServices(orgId, { onlyActive: true })]);
  // Bloqueo total de citas del negocio: no se ofrece ni se agenda nada, tampoco desde el enlace público.
  if (settings.appointmentsBlocked) return [];
  const service = pick.serviceId ? services.find((s) => s.id === pick.serviceId) ?? null : null;
  if (pick.serviceId && !service) return [];
  const all = await computeAvailabilityFor(orgId, {
    settings,
    now,
    service,
    professionalId: pick.professionalId ?? null,
    // `fromISO`/`toISO` son DÍAS (YYYY-MM-DD) en la zona del negocio, no instantes.
    fromISO: todayInTz(now, settings.timezone),
    toISO: addDaysISO(todayInTz(now, settings.timezone), DAYS_SHOWN),
  });
  const spread = spreadByDay(all, { timezone: settings.timezone, limit: 400, perDay: 24, now }).filter((s) =>
    withinDays(s.dayIso, DAYS_SHOWN, settings.timezone, now)
  );
  const days: PublicDay[] = [];
  for (const s of spread) {
    let day = days[days.length - 1];
    if (!day || day.dayIso !== s.dayIso) {
      day = { dayIso: s.dayIso, dayLabel: s.dayLabel, slots: [] };
      days.push(day);
    }
    day.slots.push({ startUtc: s.startUtc, time: s.time });
  }
  return days;
}

export type PublicBookResult = { label: string; calendarUrl: string; professionalName: string | null; serviceName: string | null };

/** Códigos que el cliente puede ver; nunca revelan si un teléfono ya existe más allá de lo imprescindible. */
export class PublicBookingError extends Error {
  constructor(
    readonly code: "invalid" | "invalid_phone" | "slot_taken" | "already_booked" | "not_found",
    message: string
  ) {
    super(message);
    this.name = "PublicBookingError";
  }
}

/** Reserva la cita. Crea (o reutiliza por teléfono) el contacto y entra al Pipeline como cualquier alta. */
export async function bookPublic(
  link: PublicLink,
  input: {
    name: string;
    phone: string;
    startUtc: string;
    serviceId?: string | null;
    professionalId?: string | null;
    notes?: string | null;
  }
): Promise<PublicBookResult> {
  const orgId = link.organizationId;
  if ((await getSettings(orgId)).appointmentsBlocked) {
    throw new PublicBookingError("slot_taken", "Por ahora no estamos agendando citas. Escríbenos.");
  }
  const name = cleanText(input.name, NAME_MAX);
  if (name.length < 2) throw new PublicBookingError("invalid", "Escribe tu nombre.");
  const digits = phoneDigits(input.phone);
  if (!digits) throw new PublicBookingError("invalid_phone", "Escribe tu teléfono con código de país, solo números.");

  const [services, pros] = await Promise.all([listServices(orgId, { onlyActive: true }), listProfessionals(orgId, { onlyActive: true })]);
  const service = input.serviceId ? services.find((s) => s.id === input.serviceId) ?? null : null;
  if (input.serviceId && !service) throw new PublicBookingError("not_found", "Ese servicio ya no está disponible.");
  if (services.length > 0 && !service) throw new PublicBookingError("invalid", "Elige un servicio.");
  const pro = input.professionalId ? pros.find((p) => p.id === input.professionalId) ?? null : null;
  if (input.professionalId && !pro) throw new PublicBookingError("not_found", "Esa persona ya no está disponible.");

  let contactId: string;
  try {
    contactId = await findOrCreateWalkInContact({ organizationId: orgId, actorUserId: null, name, phone: digits });
  } catch (err) {
    if (err instanceof WalkInPhoneError) throw new PublicBookingError("invalid_phone", "Revisa tu teléfono.");
    throw err;
  }

  const extra = cleanText(input.notes ?? "", NOTES_MAX);
  try {
    const result = await createSessionBooking({
      organizationId: orgId,
      contactId,
      startUtc: input.startUtc,
      serviceId: service?.id ?? null,
      professionalId: pro?.id ?? null,
      notes: extra ? `Reserva en línea: ${extra}` : "Reserva en línea",
      source: "manual",
      requireOffer: false,
    });
    return {
      label: result.label,
      calendarUrl: calendarUrlFor(result.booking.id),
      professionalName: result.professionalName ?? null,
      serviceName: service?.name ?? null,
    };
  } catch (err) {
    if (err instanceof BookingError) {
      if (err.code === "slot_taken" || err.code === "slot_not_offered") {
        throw new PublicBookingError("slot_taken", "Ese horario se acaba de ocupar. Elige otro.");
      }
      if (err.code === "already_booked") {
        throw new PublicBookingError("already_booked", "Ya tienes una cita con nosotros. Para cambiarla, escríbenos.");
      }
      if (err.code === "not_found") throw new PublicBookingError("not_found", "No se pudo completar la reserva.");
      throw new PublicBookingError("invalid", "No se pudo reservar ese horario. Elige otro.");
    }
    throw err;
  }
}
