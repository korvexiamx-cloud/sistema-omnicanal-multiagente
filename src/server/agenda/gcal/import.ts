import { and, eq, like } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import { GcalError, listEvents, type GEvent } from "@/server/agenda/gcal/client";
import {
  getLinkForLocation,
  getLinkForProfessional,
  IMPORT_CONNECTOR,
  markLinkError,
  markLinkSynced,
  type GcalLink,
} from "@/server/agenda/gcal/links";
import { getProfessional, listLocations } from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";
import { publish } from "@/server/events/bus";

/**
 * Google → CRM. La disponibilidad del motor sigue siendo 100% local (una query
 * y aritmética): lo que está ocupado en Google se IMPORTA como bloqueos
 * (`booking` kind `block`) de esa persona, y de ahí en adelante el motor no sabe
 * que vienen de Google. Por eso un Google caído nunca frena la pantalla de
 * agendar: se queda con los últimos bloqueos que trajo.
 */

const DAY_MS = 86_400_000;
const MAX_BLOCK_MINUTES = 14 * 24 * 60;

export type WantedBlock = {
  /** Persona a la que bloquea; null cuando bloquea un LUGAR reservable (ver `locationId`). */
  professionalId: string | null;
  /** Lugar (salón, sala…) al que bloquea, si el calendario es de un lugar que se reserva directamente. */
  locationId?: string | null;
  /** `<linkId>:<eventId>` — único por calendario, para no cruzar vínculos. */
  externalRef: string;
  startUtc: string;
  durationMinutes: number;
};

export type ExistingBlock = {
  id: string;
  professionalId: string | null;
  locationId?: string | null;
  externalRef: string | null;
  startUtc: string;
  durationMinutes: number;
};

/** Un evento de Google → el intervalo que ocupa, o null si no debe bloquear nada. */
export function eventToInterval(ev: GEvent, timezone: string): { startUtc: string; durationMinutes: number } | null {
  if (ev.status === "cancelled") return null;
  // «Mostrar como: disponible» en Google: no ocupa.
  if (ev.transparency === "transparent") return null;
  // Evento que creó el propio CRM (espejo de una cita): ya cuenta como cita.
  if (ev.extendedProperties?.private?.crmBooking) return null;

  let start: Date | null = null;
  let end: Date | null = null;
  if (ev.start?.dateTime && ev.end?.dateTime) {
    start = new Date(ev.start.dateTime);
    end = new Date(ev.end.dateTime);
  } else if (ev.start?.date && ev.end?.date) {
    // Todo el día: ocupa de 00:00 a 00:00 en la zona del negocio (fin exclusivo).
    start = zonedWallClockToUtc(ev.start.date, "00:00", timezone);
    end = zonedWallClockToUtc(ev.end.date, "00:00", timezone);
  }
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const minutes = Math.ceil((end.getTime() - start.getTime()) / 60_000);
  if (minutes <= 0) return null;
  return { startUtc: start.toISOString(), durationMinutes: Math.min(minutes, MAX_BLOCK_MINUTES) };
}

/** Diferencia entre lo que ya está importado y lo que Google dice ahora. Pura. */
export function planBlockSync(existing: ExistingBlock[], wanted: WantedBlock[]) {
  const keyOf = (professionalId: string | null, locationId: string | null | undefined, ref: string | null) =>
    `${professionalId ?? ""}|${locationId ?? ""}|${ref ?? ""}`;
  const have = new Map(existing.map((e) => [keyOf(e.professionalId, e.locationId, e.externalRef), e]));
  const want = new Map(wanted.map((w) => [keyOf(w.professionalId, w.locationId, w.externalRef), w]));
  const insert: WantedBlock[] = [];
  const update: { id: string; startUtc: string; durationMinutes: number }[] = [];
  const remove: string[] = [];
  for (const [k, w] of want) {
    const e = have.get(k);
    if (!e) insert.push(w);
    else if (e.startUtc !== w.startUtc || e.durationMinutes !== w.durationMinutes) {
      update.push({ id: e.id, startUtc: w.startUtc, durationMinutes: w.durationMinutes });
    }
  }
  for (const [k, e] of have) if (!want.has(k)) remove.push(e.id);
  return { insert, update, remove };
}

const running = new Set<string>();

/** Trae lo ocupado de UN calendario (de una persona o de una ubicación) y lo deja como bloqueos. */
export async function syncLink(link: GcalLink, now: Date = new Date()): Promise<{ changed: number }> {
  if (running.has(link.id)) return { changed: 0 };
  running.add(link.id);
  try {
    const db = getDb();
    const settings = await getSettings(link.organizationId);

    // A quién bloquea: la persona dueña del calendario, o todos los de la ubicación.
    let proIds: (string | null)[] = [];
    // Un lugar que se reserva directamente (salón, sala…): el evento cierra EL LUGAR, no a las personas.
    const bookableLocation = link.locationId
      ? (await listLocations(link.organizationId)).find((l) => l.id === link.locationId && l.bookable) ?? null
      : null;
    if (bookableLocation) proIds = [null];
    else if (link.professionalId) proIds = [link.professionalId];
    else if (link.locationId) {
      const pros = await db
        .select({ id: schema.agendaProfessional.id })
        .from(schema.agendaProfessional)
        .where(
          scoped(
            schema.agendaProfessional.organizationId,
            link.organizationId,
            eq(schema.agendaProfessional.locationId, link.locationId),
            eq(schema.agendaProfessional.active, true)
          )
        );
      proIds = pros.map((p) => p.id);
    }

    const fromIso = new Date(now.getTime() - DAY_MS).toISOString();
    const toIso = new Date(now.getTime() + (Math.max(settings.maxDaysAhead, 7) + 1) * DAY_MS).toISOString();
    const events = await listEvents(link, { fromIso, toIso });

    const wanted: WantedBlock[] = [];
    for (const ev of events) {
      const iv = eventToInterval(ev, settings.timezone);
      if (!iv) continue;
      for (const professionalId of proIds) {
        wanted.push({ professionalId, locationId: bookableLocation?.id ?? null, externalRef: `${link.id}:${ev.id}`, ...iv });
      }
    }

    const rows = await db
      .select({
        id: schema.booking.id,
        professionalId: schema.booking.professionalId,
        locationId: schema.booking.locationId,
        externalRef: schema.booking.externalRef,
        scheduledAt: schema.booking.scheduledAt,
        durationMinutes: schema.booking.durationMinutes,
      })
      .from(schema.booking)
      .where(
        and(
          eq(schema.booking.organizationId, link.organizationId),
          eq(schema.booking.connector, IMPORT_CONNECTOR),
          like(schema.booking.externalRef, `${link.id}:%`)
        )
      );
    const existing: ExistingBlock[] = rows.map((r) => ({
      id: r.id,
      professionalId: r.professionalId,
      locationId: r.locationId,
      externalRef: r.externalRef,
      startUtc: r.scheduledAt.toISOString(),
      durationMinutes: r.durationMinutes,
    }));

    const plan = planBlockSync(existing, wanted);
    let changed = 0;

    for (const w of plan.insert) {
      // `onConflictDoNothing`: si ya hay una cita o bloqueo exactamente a esa hora, ese hueco ya está ocupado.
      const inserted = await db
        .insert(schema.booking)
        .values({
          id: newId("booking"),
          organizationId: link.organizationId,
          kind: "block",
          source: "manual",
          professionalId: w.professionalId,
          locationId: w.locationId ?? null,
          scheduledAt: new Date(w.startUtc),
          durationMinutes: w.durationMinutes,
          connector: IMPORT_CONNECTOR,
          externalRef: w.externalRef,
          // Nunca se copia el título del evento: es privado de la persona.
          notes: "Ocupado en Google Calendar",
        })
        .onConflictDoNothing()
        .returning({ id: schema.booking.id });
      changed += inserted.length;
    }
    for (const u of plan.update) {
      await db
        .update(schema.booking)
        .set({ scheduledAt: new Date(u.startUtc), durationMinutes: u.durationMinutes, updatedAt: new Date() })
        .where(eq(schema.booking.id, u.id))
        .then(() => {
          changed += 1;
        })
        .catch(() => {
          // El nuevo instante choca con otra cita exacta: se deja el anterior hasta el próximo barrido.
        });
    }
    for (const id of plan.remove) {
      await db.delete(schema.booking).where(eq(schema.booking.id, id));
      changed += 1;
    }

    await markLinkSynced(link.id);
    if (changed > 0) publish(link.organizationId, { type: "booking.updated", data: { bookingId: "google-sync" } });
    return { changed };
  } catch (err) {
    const authBroken = err instanceof GcalError && err.authBroken;
    console.warn(`[gcal] sincronización ${link.id} falló: ${err}`);
    await markLinkError(link.id, err instanceof Error ? err.message : String(err), authBroken).catch(() => {});
    return { changed: 0 };
  } finally {
    running.delete(link.id);
  }
}

/**
 * Antes de confirmar una cita: refresca los calendarios de esa persona (y de su
 * ubicación) si llevan más de `maxAgeMs` sin sincronizar. Con tope de tiempo y
 * a prueba de fallos: Google lento o caído NO frena el agendado.
 */
export async function refreshForProfessional(
  organizationId: string,
  professionalId: string,
  opts: { maxAgeMs?: number; timeoutMs?: number } = {}
): Promise<void> {
  const maxAge = opts.maxAgeMs ?? 60_000;
  try {
    const pro = await getProfessional(organizationId, professionalId);
    const links = [
      await getLinkForProfessional(organizationId, professionalId),
      pro?.locationId ? await getLinkForLocation(organizationId, pro.locationId) : null,
    ].filter((l): l is GcalLink => !!l && l.status === "connected");
    const stale = links.filter((l) => !l.lastSyncedAt || Date.now() - l.lastSyncedAt.getTime() > maxAge);
    if (stale.length === 0) return;
    await Promise.race([
      Promise.all(stale.map((l) => syncLink(l))),
      new Promise<void>((resolve) => setTimeout(resolve, opts.timeoutMs ?? 4_000)),
    ]);
  } catch (err) {
    console.warn(`[gcal] no pude refrescar antes de agendar: ${err}`);
  }
}

/** Igual que `refreshForProfessional`, pero para el calendario de un LUGAR (salón, sala…). */
export async function refreshForLocation(
  organizationId: string,
  locationId: string,
  opts: { maxAgeMs?: number; timeoutMs?: number } = {}
): Promise<void> {
  const maxAge = opts.maxAgeMs ?? 60_000;
  try {
    const link = await getLinkForLocation(organizationId, locationId);
    if (!link || link.status !== "connected") return;
    if (link.lastSyncedAt && Date.now() - link.lastSyncedAt.getTime() <= maxAge) return;
    await Promise.race([syncLink(link), new Promise<void>((resolve) => setTimeout(resolve, opts.timeoutMs ?? 4_000))]);
  } catch (err) {
    console.warn(`[gcal] no pude refrescar el lugar antes de reservar: ${err}`);
  }
}
