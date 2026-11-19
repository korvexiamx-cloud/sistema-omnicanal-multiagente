import { and, asc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { extraDaysOf, extraWindowError, type ExtraHourRow, type ExtraHoursInput } from "@/lib/extra-hours";
import { publish } from "@/server/events/bus";

/** Horario extra por fecha (ver `lib/extra-hours.ts`). La disponibilidad lo suma al horario semanal. */

type Row = typeof schema.agendaExtraHours.$inferSelect;

const toDto = (r: Row): ExtraHourRow => ({
  id: r.id,
  day: r.day,
  start: r.startTime,
  end: r.endTime,
  professionalId: r.professionalId,
  locationId: r.locationId,
  notes: r.notes,
});

/**
 * Franjas extra que aplican a un calendario: el de una persona (las suyas + las de su lugar + las de todo el negocio), el de un lugar
 * (solo las de ese lugar) o el único (las de todo el negocio). Sin `scope` devuelve todas (para dibujar el calendario).
 */
export async function listExtraHours(
  organizationId: string,
  opts: {
    fromDay: string;
    toDay: string;
    scope?: { professionalId?: string | null; locationId?: string | null; professionalLocationId?: string | null };
  }
): Promise<ExtraHourRow[]> {
  const t = schema.agendaExtraHours;
  const scope = opts.scope;
  let who;
  if (scope?.locationId) who = eq(t.locationId, scope.locationId);
  else if (scope?.professionalId) {
    // Las horas extra del LUGAR donde atiende la persona también le abren agenda a ella.
    who = or(
      eq(t.professionalId, scope.professionalId),
      and(isNull(t.professionalId), isNull(t.locationId)),
      scope.professionalLocationId ? eq(t.locationId, scope.professionalLocationId) : undefined
    );
  } else if (scope) who = and(isNull(t.professionalId), isNull(t.locationId));
  const rows = await getDb()
    .select()
    .from(t)
    .where(scoped(t.organizationId, organizationId, gte(t.day, opts.fromDay), lte(t.day, opts.toDay), who))
    .orderBy(asc(t.day), asc(t.startTime))
    .limit(2000);
  return rows.map(toDto);
}

export class ExtraHoursError extends Error {
  constructor(
    public code: "invalid" | "not_found",
    message: string
  ) {
    super(message);
  }
}

/** Crea una franja por cada día del rango. Valida que la persona o el lugar sean de la organización. */
export async function createExtraHours(
  organizationId: string,
  input: ExtraHoursInput,
  userId: string | null
): Promise<ExtraHourRow[]> {
  const bad = extraWindowError(input.startTime, input.endTime);
  if (bad) throw new ExtraHoursError("invalid", bad);
  const days = extraDaysOf(input.day, input.endDay);
  if (days.length === 0) throw new ExtraHoursError("invalid", "El rango de días no es válido");
  const db = getDb();
  if (input.professionalId && input.locationId) {
    throw new ExtraHoursError("invalid", "Elige una persona o un lugar, no ambos");
  }
  if (input.professionalId) {
    const [p] = await db
      .select({ id: schema.agendaProfessional.id })
      .from(schema.agendaProfessional)
      .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.id, input.professionalId)))
      .limit(1);
    if (!p) throw new ExtraHoursError("not_found", "Persona no encontrada");
  }
  if (input.locationId) {
    const [l] = await db
      .select({ id: schema.agendaLocation.id })
      .from(schema.agendaLocation)
      .where(scoped(schema.agendaLocation.organizationId, organizationId, eq(schema.agendaLocation.id, input.locationId)))
      .limit(1);
    if (!l) throw new ExtraHoursError("not_found", "Lugar no encontrado");
  }
  const rows = await db
    .insert(schema.agendaExtraHours)
    .values(
      days.map((day) => ({
        id: newId("agendaExtraHours"),
        organizationId,
        professionalId: input.professionalId ?? null,
        locationId: input.locationId ?? null,
        day,
        startTime: input.startTime,
        endTime: input.endTime,
        notes: input.notes?.trim() || null,
        createdByUserId: userId,
      }))
    )
    .returning();
  publish(organizationId, { type: "booking.updated", data: { bookingId: rows[0]!.id } });
  return rows.map(toDto);
}

export async function getExtraHours(organizationId: string, id: string): Promise<ExtraHourRow | null> {
  const [r] = await getDb()
    .select()
    .from(schema.agendaExtraHours)
    .where(scoped(schema.agendaExtraHours.organizationId, organizationId, eq(schema.agendaExtraHours.id, id)))
    .limit(1);
  return r ? toDto(r) : null;
}

export async function deleteExtraHours(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.agendaExtraHours)
    .where(scoped(schema.agendaExtraHours.organizationId, organizationId, eq(schema.agendaExtraHours.id, id)))
    .returning({ id: schema.agendaExtraHours.id });
  if (rows.length > 0) publish(organizationId, { type: "booking.updated", data: { bookingId: id } });
  return rows.length > 0;
}
