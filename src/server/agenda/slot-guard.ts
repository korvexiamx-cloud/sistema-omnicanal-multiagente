import { and, eq, gte, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { occupies } from "@/lib/agenda-occupies";

/**
 * Cierre de la carrera «validar hueco + INSERT» para cualquier traslape, no solo el de la misma hora exacta.
 *
 * El índice único parcial de `booking` solo separa dos citas que empiezan en el MISMO instante; una de 30 min a las
 * 10:00 y otra de 60 min a las 10:15 sí pasaban las dos. No se agrega una restricción de exclusión (necesita una
 * extensión y los datos existentes pueden traslapar): se serializa por calendario con un candado asesor de
 * transacción y se vuelve a mirar el traslape ya DENTRO de la transacción, antes de escribir.
 */

export type Db = ReturnType<typeof getDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** El hueco que se iba a escribir ya lo ocupa otra cita o bloqueo (la ruta lo traduce a `slot_taken`). */
export class SlotOverlapError extends Error {
  constructor() {
    super("El horario se traslapa con otra cita o bloqueo");
    this.name = "SlotOverlapError";
  }
}

/** Cuánto hacia atrás se buscan BLOQUEOS que sigan vigentes (tope de un bloqueo: 60 días). */
const BLOCK_LOOKBACK_MS = 60 * 24 * 3600 * 1000;
/**
 * Cuánto hacia atrás se buscan CITAS (sesiones) que aún puedan estar corriendo. Una cita dura como máximo 12 h (720 min);
 * se deja un margen holgado de 7 días. Antes eran 60 días como los bloqueos: en un negocio con volumen eso eran miles de filas.
 */
const SESSION_LOOKBACK_MS = 7 * 24 * 3600 * 1000;
/** Tope de filas candidatas. Si se alcanza, NO se adivina: se rechaza (fallar cerrado), nunca se deja pasar un choque. */
const MAX_CANDIDATES = 5000;

/**
 * Prefiltro en SQL de lo que `occupies` puede aceptar para este calendario (un SUPERCONJUNTO: `occupies` se vuelve a
 * aplicar en JS). Sin esto se traían las citas de TODAS las personas del negocio.
 */
function candidatesOf(who: {
  professionalId?: string | null;
  locationId?: string | null;
  professionalLocationId?: string | null;
}): SQL | undefined {
  const b = schema.booking;
  const generalBlock = and(eq(b.kind, "block"), isNull(b.professionalId), isNull(b.locationId));
  if (who.locationId) return or(eq(b.locationId, who.locationId), generalBlock);
  const mine = and(
    isNull(b.locationId),
    who.professionalId === undefined ? undefined : or(isNull(b.professionalId), eq(b.professionalId, who.professionalId ?? ""))
  );
  if (!who.professionalLocationId) return mine;
  return or(mine, and(eq(b.kind, "block"), isNull(b.professionalId), eq(b.locationId, who.professionalLocationId)));
}

/** Llave del candado: organización + persona + lugar (vacío = el calendario único / todo el negocio). */
export function slotLockKey(
  organizationId: string,
  professionalId: string | null | undefined,
  locationId: string | null | undefined
): string {
  return `${organizationId}|${professionalId ?? ""}|${locationId ?? ""}`;
}

/** Toma el candado del calendario hasta que termine la transacción y confirma que el hueco sigue libre. */
export async function lockAndAssertFree(
  tx: Tx,
  input: {
    organizationId: string;
    professionalId?: string | null;
    locationId?: string | null;
    /** Lugar donde atiende la persona: un cierre de ese lugar también la ocupa. */
    professionalLocationId?: string | null;
    startUtc: Date;
    durationMinutes: number;
    /** Al reprogramar: la propia cita no cuenta contra sí misma. */
    excludeBookingId?: string;
  }
): Promise<void> {
  const key = slotLockKey(input.organizationId, input.professionalId, input.locationId);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);

  const start = input.startUtc.getTime();
  const end = start + input.durationMinutes * 60_000;
  const who = input.locationId
    ? { locationId: input.locationId }
    : { professionalId: input.professionalId ?? undefined, professionalLocationId: input.professionalLocationId };
  const b = schema.booking;
  const rows = await tx
    .select({
      id: b.id,
      kind: b.kind,
      scheduledAt: b.scheduledAt,
      durationMinutes: b.durationMinutes,
      professionalId: b.professionalId,
      locationId: b.locationId,
    })
    .from(b)
    .where(
      scoped(
        b.organizationId,
        input.organizationId,
        and(
          inArray(b.status, ["agendada", "realizada"]),
          eq(b.isTest, false),
          lt(b.scheduledAt, new Date(end)),
          // Bloqueos: hasta 60 días atrás. Citas: solo las que aún pueden estar corriendo.
          or(
            and(eq(b.kind, "block"), gte(b.scheduledAt, new Date(start - BLOCK_LOOKBACK_MS))),
            and(eq(b.kind, "session"), gte(b.scheduledAt, new Date(start - SESSION_LOOKBACK_MS)))
          ),
          candidatesOf(who)
        )
      )
    )
    .limit(MAX_CANDIDATES);

  // Demasiadas candidatas: no se puede asegurar que se vieron todas → se trata como ocupado.
  if (rows.length >= MAX_CANDIDATES) throw new SlotOverlapError();

  for (const r of rows) {
    if (r.id === input.excludeBookingId) continue;
    if (!occupies(r, who)) continue;
    const rStart = r.scheduledAt.getTime();
    if (rStart < end && start < rStart + r.durationMinutes * 60_000) throw new SlotOverlapError();
  }
}
