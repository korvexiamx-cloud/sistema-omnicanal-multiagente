import { and, eq, gte, isNull, lt, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addIsoDays } from "@/lib/time/block-days";
import { dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { cancelBooking, createWholeDayBlocks } from "@/server/agenda/service";

/**
 * Días en que TODO el negocio está cerrado (festivos, vacaciones, un evento): son los bloqueos de día completo sin
 * persona ni lugar. Un día cerrado no se ofrece, no se agenda y el agente dice por qué (la nota del bloqueo).
 */

/** Un bloqueo de día completo dura unas 24 h (23 o 25 el día que cambia la hora). */
const WHOLE_DAY_MIN = 22 * 60;

export type Closure = { id: string; notes: string | null };

/** Los días cerrados entre dos fechas (YYYY-MM-DD, inclusive) → bloqueo que los cierra. */
export async function businessClosures(
  organizationId: string,
  fromDay: string,
  toDay: string,
  tz: string
): Promise<Map<string, Closure>> {
  const from = zonedWallClockToUtc(addIsoDays(fromDay, -1), "00:00", tz) ?? new Date(0);
  const to = zonedWallClockToUtc(addIsoDays(toDay, 2), "00:00", tz) ?? new Date(8.64e15);
  const rows = await getDb()
    .select({
      id: schema.booking.id,
      scheduledAt: schema.booking.scheduledAt,
      durationMinutes: schema.booking.durationMinutes,
      notes: schema.booking.notes,
    })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.kind, "block"),
          eq(schema.booking.status, "agendada"),
          isNull(schema.booking.professionalId),
          isNull(schema.booking.locationId),
          gte(schema.booking.scheduledAt, from),
          lte(schema.booking.scheduledAt, to)
        )
      )
    );
  const out = new Map<string, Closure>();
  for (const r of rows) {
    if (r.durationMinutes < WHOLE_DAY_MIN) continue;
    const day = dayIsoInTz(r.scheduledAt, tz);
    if (day >= fromDay && day <= toDay && !out.has(day)) out.set(day, { id: r.id, notes: r.notes ?? null });
  }
  return out;
}

/** ¿Ese día el negocio está cerrado? Devuelve la nota del cierre («Navidad») si la tiene. */
export async function closureOnDay(organizationId: string, dayISO: string, tz: string): Promise<Closure | null> {
  return (await businessClosures(organizationId, dayISO, dayISO, tz)).get(dayISO) ?? null;
}

export type CloseResult = {
  date: string;
  status: "cerrado" | "ya_cerrado";
  /** Citas ya agendadas ese día: el cierre no las toca (nadie pierde una cita sin enterarse), pero hay que avisarles. */
  citas: number;
};

/** Citas de personas ya agendadas en un día de calendario de la zona del negocio. */
async function bookedOnDay(organizationId: string, dayISO: string, tz: string): Promise<number> {
  const from = zonedWallClockToUtc(dayISO, "00:00", tz);
  const to = zonedWallClockToUtc(addIsoDays(dayISO, 1), "00:00", tz);
  if (!from || !to) return 0;
  const rows = await getDb()
    .select({ id: schema.booking.id })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.kind, "session"),
          eq(schema.booking.status, "agendada"),
          eq(schema.booking.isTest, false),
          gte(schema.booking.scheduledAt, from),
          lt(schema.booking.scheduledAt, to)
        )
      )
    );
  return rows.length;
}

/**
 * Cierra los días indicados (cada uno con su nombre). Un día que ya estaba cerrado se salta. Un día con citas ya
 * agendadas SE CIERRA para lo nuevo, pero esas citas no se tocan: el resultado dice cuántas son para que se muevan o se
 * avise a esos clientes.
 */
export async function closeDays(
  organizationId: string,
  days: { date: string; name: string }[],
  tz: string
): Promise<CloseResult[]> {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length === 0) return [];
  const already = await businessClosures(organizationId, sorted[0]!.date, sorted[sorted.length - 1]!.date, tz);
  const out: CloseResult[] = [];
  for (const d of sorted) {
    const citas = await bookedOnDay(organizationId, d.date, tz);
    if (already.has(d.date)) {
      out.push({ date: d.date, status: "ya_cerrado", citas });
      continue;
    }
    await createWholeDayBlocks({ organizationId, fromDay: d.date, toDay: d.date, notes: d.name });
    out.push({ date: d.date, status: "cerrado", citas });
  }
  return out;
}

/** Vuelve a abrir un día cerrado (quita su bloqueo). false si ese día no estaba cerrado. */
export async function reopenDay(organizationId: string, dayISO: string, tz: string): Promise<boolean> {
  const c = await closureOnDay(organizationId, dayISO, tz);
  if (!c) return false;
  await cancelBooking({ organizationId, bookingId: c.id });
  return true;
}
