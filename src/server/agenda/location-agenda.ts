import { and, asc, eq, gte, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addDaysISO, dayIsoInTz, labelInTz, timeInTz, todayInTz } from "@/lib/time/slots";
import { computeAvailabilityFor } from "@/server/agenda/availability";
import { listLocations, listProfessionals } from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";

/**
 * La agenda de UN lugar (sucursal, salón, sala…) vista desde Ajustes: sus cierres
 * (bloqueos con `location_id`) y las citas / reservas que caen en él. No hay datos
 * propios: son las mismas filas de `booking` que ve el calendario.
 */
export async function getLocationAgenda(organizationId: string, locationId: string) {
  const tz = (await getSettings(organizationId)).timezone;
  const rows = await getDb()
    .select({
      id: schema.booking.id,
      scheduledAt: schema.booking.scheduledAt,
      durationMinutes: schema.booking.durationMinutes,
      notes: schema.booking.notes,
      contactName: schema.contact.name,
    })
    .from(schema.booking)
    .leftJoin(schema.contact, eq(schema.booking.contactId, schema.contact.id))
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.locationId, locationId),
          eq(schema.booking.status, "agendada"),
          eq(schema.booking.isTest, false),
          ne(schema.booking.kind, "block"),
          gte(schema.booking.scheduledAt, new Date())
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(30);
  const blockRows = await getDb()
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.kind, "block"),
          eq(schema.booking.locationId, locationId),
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
      return { id: b.id, startUtc, endUtc, notes: b.notes, label: `${labelInTz(startUtc, tz)} → ${labelInTz(endUtc, tz)}` };
    })
    .filter((b) => Date.parse(b.endUtc) > now);
  const upcoming = rows.map((r) => ({
    id: r.id,
    contactName: r.contactName,
    minutes: r.durationMinutes,
    notes: r.notes,
    label: labelInTz(r.scheduledAt.toISOString(), tz),
  }));

  // Cómo se atiende este lugar: se DEDUCE de lo que ya hay (no es un interruptor nuevo).
  const location = (await listLocations(organizationId)).find((l) => l.id === locationId);
  const people = (await listProfessionals(organizationId, { onlyActive: true })).filter((p) => p.locationId === locationId);
  const mode: "lugar" | "equipo" | "horario" = location?.bookable ? "lugar" : people.length > 0 ? "equipo" : "horario";

  // Próximos huecos de la semana: los de la gente que atiende en este lugar (misma cuenta que el calendario).
  const today = todayInTz(new Date(), tz);
  const found = new Map<string, { startUtc: string; label: string; day: string; time: string }>();
  if (mode === "equipo") {
    for (const p of people) {
      const slots = await computeAvailabilityFor(organizationId, {
        professionalId: p.id,
        fromISO: today,
        toISO: addDaysISO(today, 6),
      });
      for (const sl of slots.filter((x) => x.professionalId === p.id)) {
        if (found.has(sl.startUtc)) continue;
        found.set(sl.startUtc, {
          startUtc: sl.startUtc,
          label: sl.label,
          day: dayIsoInTz(new Date(sl.startUtc), tz),
          time: timeInTz(sl.startUtc, tz),
        });
      }
    }
  }
  const nextSlots = [...found.values()].sort((a, b) => a.startUtc.localeCompare(b.startUtc)).slice(0, 400);

  return { blocks, upcoming, timezone: tz, mode, peopleCount: people.length, nextSlots };
}
