import { and, asc, eq, gte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { fitsHours, type WeeklyHours } from "@/lib/pro-agenda";
import { addDaysISO, dayIsoInTz, labelInTz, timeInTz, todayInTz, weekdayKeyOf } from "@/lib/time/slots";
import { computeAvailabilityFor, effectiveWeeklyHours } from "@/server/agenda/availability";
import { listLocations, listProfessionals, listServices, type Professional } from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";

/**
 * La agenda de UNA persona vista desde su perfil. No hay datos propios: todo
 * se lee y se escribe en las mismas tablas que Ajustes → Agenda
 * (`agenda_professional.weekly_hours/location_id`, `agenda_service`, bloqueos
 * en `booking`), así las dos pantallas jamás se desincronizan.
 */

type AffectedBooking = { id: string; contactName: string | null; startUtc: string; label: string };

export async function getProfessionalById(organizationId: string, id: string): Promise<Professional | null> {
  return (await listProfessionals(organizationId)).find((p) => p.id === id) ?? null;
}

/** Citas futuras de la persona que quedarían FUERA del horario efectivo propuesto. No toca nada. */
export async function findHourConflicts(
  organizationId: string,
  pro: Professional,
  candidate: { weeklyHours?: WeeklyHours | null; locationId?: string | null }
): Promise<AffectedBooking[]> {
  const settings = await getSettings(organizationId);
  const tz = settings.timezone;
  const merged: Professional = {
    ...pro,
    weeklyHours: candidate.weeklyHours !== undefined ? candidate.weeklyHours : pro.weeklyHours,
    locationId: candidate.locationId !== undefined ? candidate.locationId : pro.locationId,
  };
  const locationsById = new Map((await listLocations(organizationId)).map((l) => [l.id, l] as const));
  const hours = effectiveWeeklyHours(merged, locationsById, settings);
  const rows = await upcomingSessions(organizationId, pro.id);
  const out: AffectedBooking[] = [];
  for (const r of rows) {
    const startUtc = r.scheduledAt.toISOString();
    const dayIso = dayIsoInTz(r.scheduledAt, tz);
    const wd = weekdayKeyOf(dayIso, tz);
    const [h, m] = timeInTz(startUtc, tz).split(":").map(Number);
    const startMin = (h ?? 0) * 60 + (m ?? 0);
    if (!wd || !fitsHours(hours, wd, startMin, r.durationMinutes)) {
      out.push({ id: r.id, contactName: r.contactName, startUtc, label: labelInTz(startUtc, tz) });
    }
  }
  return out;
}

/** Citas futuras de la persona que caerían dentro de un bloqueo [startUtc, endUtc). */
export async function findBlockConflicts(
  organizationId: string,
  professionalId: string,
  startUtc: Date,
  endUtc: Date
): Promise<AffectedBooking[]> {
  const settings = await getSettings(organizationId);
  const rows = await upcomingSessions(organizationId, professionalId);
  return rows
    .filter((r) => {
      const s = r.scheduledAt.getTime();
      const e = s + r.durationMinutes * 60_000;
      return s < endUtc.getTime() && e > startUtc.getTime();
    })
    .map((r) => ({
      id: r.id,
      contactName: r.contactName,
      startUtc: r.scheduledAt.toISOString(),
      label: labelInTz(r.scheduledAt.toISOString(), settings.timezone),
    }));
}

async function upcomingSessions(organizationId: string, professionalId: string) {
  return getDb()
    .select({
      id: schema.booking.id,
      scheduledAt: schema.booking.scheduledAt,
      durationMinutes: schema.booking.durationMinutes,
      contactName: schema.contact.name,
    })
    .from(schema.booking)
    .leftJoin(schema.contact, eq(schema.booking.contactId, schema.contact.id))
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.kind, "session"),
          eq(schema.booking.status, "agendada"),
          eq(schema.booking.isTest, false),
          eq(schema.booking.professionalId, professionalId),
          gte(schema.booking.scheduledAt, new Date())
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt));
}

export async function getProAgendaView(organizationId: string, pro: Professional) {
  const settings = await getSettings(organizationId);
  const tz = settings.timezone;
  const [locations, services] = await Promise.all([listLocations(organizationId), listServices(organizationId)]);
  const locationsById = new Map(locations.map((l) => [l.id, l] as const));
  const location = pro.locationId ? locationsById.get(pro.locationId) : undefined;
  const source: "propio" | "ubicación" | "general" = pro.weeklyHours
    ? "propio"
    : location?.weeklyHours
      ? "ubicación"
      : "general";

  const blockRows = await getDb()
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.kind, "block"),
          eq(schema.booking.professionalId, pro.id),
          eq(schema.booking.status, "agendada")
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt));
  const now = Date.now();
  const blocks = blockRows
    .map((b) => {
      const startUtc = b.scheduledAt.toISOString();
      const endUtc = new Date(b.scheduledAt.getTime() + b.durationMinutes * 60_000).toISOString();
      return {
        id: b.id,
        startUtc,
        endUtc,
        notes: b.notes,
        label: `${labelInTz(startUtc, tz)} → ${labelInTz(endUtc, tz)}`,
      };
    })
    .filter((b) => Date.parse(b.endUtc) > now);

  const today = todayInTz(new Date(), tz);
  const slots = pro.active
    ? (
        await computeAvailabilityFor(organizationId, {
          professionalId: pro.id,
          fromISO: today,
          toISO: addDaysISO(today, 6),
        })
      )
        .filter((s) => s.professionalId === pro.id)
        // Una semana completa, lista por día y hora (tope de seguridad por si hay muchísimos huecos).
        .slice(0, 400)
        .map((s) => ({
          startUtc: s.startUtc,
          label: s.label,
          day: dayIsoInTz(new Date(s.startUtc), tz),
          time: timeInTz(s.startUtc, tz),
        }))
    : [];

  return {
    professional: {
      id: pro.id,
      name: pro.name,
      userId: pro.userId,
      locationId: pro.locationId,
      placeNumbers: pro.placeNumbers,
      weeklyHours: pro.weeklyHours,
      active: pro.active,
      bufferMinutes: pro.bufferMinutes ?? null,
      minNoticeMinutes: pro.minNoticeMinutes ?? null,
      maxDaysAhead: pro.maxDaysAhead ?? null,
    },
    /** Reglas del negocio: lo que se usa donde la persona no puso las suyas. */
    businessRules: {
      bufferMinutes: settings.bufferMinutes,
      minNoticeMinutes: settings.minNoticeMinutes ?? settings.minNoticeHours * 60,
      maxDaysAhead: settings.maxDaysAhead,
    },
    timezone: tz,
    effective: {
      hours: effectiveWeeklyHours(pro, locationsById, settings),
      source,
    },
    generalHours: settings.weeklyHours,
    locations: locations.filter((l) => l.active).map((l) => ({ id: l.id, name: l.name, maxConcurrent: l.maxConcurrent })),
    services: services
      .filter((s) => s.active)
      .map((s) => ({ id: s.id, name: s.name, attends: s.professionalIds.length === 0 || s.professionalIds.includes(pro.id) })),
    blocks,
    nextSlots: slots,
  };
}
