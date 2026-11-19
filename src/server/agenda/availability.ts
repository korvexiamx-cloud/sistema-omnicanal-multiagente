import { lastFirstVisitPerProfessional, pickFirstVisitProfessional } from "@/server/agenda/first-visit";
import { and, desc, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  addDaysISO,
  eachDateInRange,
  expandWorkingDayToUtc,
  labelInTz,
  overlaps,
  todayInTz,
  WEEKDAYS,
  weekdayKeyOf,
  zonedWallClockToUtc,
  type SlotUtc,
} from "@/lib/time/slots";
import { occupies } from "@/lib/agenda-occupies";
import { dayIntervalsWithExtra } from "@/lib/extra-hours";
import { clusterSlotsByDay, normalizePlaceNumbers, placeFits, type PlaceBooking } from "@/lib/shared-place";
import { listExtraHours } from "@/server/agenda/extra-hours";
import {
  getSettings,
  type CalendarSettings,
  type WeeklyHours,
} from "@/server/agenda/settings";
import {
  listLocations,
  listProfessionals,
  professionalsForService,
  type AgendaLocation,
  type AgendaService,
  type Professional,
} from "@/server/agenda/resources";

/**
 * 015 — Motor de disponibilidad:
 *   horario semanal del negocio − citas activas − bloqueos manuales.
 *
 * Limitación v1 documentada (Constitución VII): NO lee calendarios externos.
 * Es una decisión, no un olvido: meter al proveedor en este camino acoplaría su
 * latencia y sus caídas a la pantalla que más se usa. Los compromisos de fuera
 * se reflejan con bloqueos manuales.
 */

export type AvailableSlot = SlotUtc & { label: string };

/**
 * PURA: expande el horario semanal a slots candidatos en UTC. Sin BD, sin
 * reloj — se testea sola (tests/unit/availability.test.ts).
 */
export function buildCandidateSlots(
  settings: CalendarSettings,
  fromISO: string,
  toISO: string,
  opts?: {
    /** Horario propio de un profesional; por defecto, el general del negocio. */
    weeklyHours?: WeeklyHours;
    /** Duración de la cita (servicio); por defecto, `slotMinutes`. */
    durationMinutes?: number;
    /** Franjas EXTRA por fecha: se suman al horario semanal (y abren un día que normalmente está cerrado). */
    extraHours?: { day: string; start: string; end: string }[];
  }
): SlotUtc[] {
  const hours = opts?.weeklyHours ?? settings.weeklyHours;
  const tz = settings.timezone;
  const candidates: SlotUtc[] = [];
  for (const date of eachDateInRange(fromISO, toISO)) {
    const weekday = weekdayKeyOf(date, tz);
    if (!weekday) continue;
    const intervals = dayIntervalsWithExtra(hours[weekday] ?? [], opts?.extraHours ?? [], date);
    if (intervals.length === 0) continue; // día cerrado
    candidates.push(
      ...expandWorkingDayToUtc(
        date,
        intervals,
        tz,
        settings.slotMinutes,
        settings.bufferMinutes,
        opts?.durationMinutes
      )
    );
  }
  return candidates;
}

/**
 * PURA: descarta lo que ya pasó (con aviso mínimo) y lo que se solapa con algo
 * ocupado, ordena y etiqueta.
 */
export function filterFreeSlots(
  candidates: SlotUtc[],
  busy: SlotUtc[],
  opts: {
    now: Date;
    minNoticeHours: number;
    /** Aviso mínimo en minutos; si viene, manda sobre `minNoticeHours`. */
    minNoticeMinutes?: number;
    timezone: string;
    /** El respiro se cuenta ANTES y DESPUÉS de cada cita ocupada, sea cual sea su duración. */
    bufferMinutes?: number;
    /**
     * Solo los primeros N huecos. Se corta ANTES de etiquetar: `labelInTz`
     * crea un Intl.DateTimeFormat por hueco, y con miles de candidatos era lo
     * que hacía tardar ~10 s la pantalla de citas (que solo muestra unos pocos).
     */
    limit?: number;
  }
): AvailableSlot[] {
  const noticeMinutes = opts.minNoticeMinutes ?? opts.minNoticeHours * 60;
  const minStartMs = opts.now.getTime() + noticeMinutes * 60_000;
  const pad = Math.max(0, opts.bufferMinutes ?? 0) * 60_000;
  if (pad > 0) {
    // El respiro va a los DOS lados: ni un hueco que empiece pegado al final de una cita ni uno que termine pegado a su inicio.
    busy = busy.map((b) => ({
      startUtc: new Date(Date.parse(b.startUtc) - pad).toISOString(),
      endUtc: new Date(Date.parse(b.endUtc) + pad).toISOString(),
    }));
  }
  const free = candidates
    .filter((c) => Date.parse(c.startUtc) >= minStartMs)
    .filter(
      (c) =>
        !busy.some((b) => overlaps(c.startUtc, c.endUtc, b.startUtc, b.endUtc))
    )
    .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
  return (opts.limit && opts.limit > 0 ? free.slice(0, opts.limit) : free).map((c) => ({ ...c, label: labelInTz(c.startUtc, opts.timezone) }));
}

export async function computeAvailability(
  organizationId: string,
  opts?: {
    fromISO?: string;
    toISO?: string;
    excludeBookingId?: string;
    now?: Date;
    settings?: CalendarSettings;
    /**
     * De QUIÉN es el calendario. `undefined` = agenda de un solo calendario
     * (todas las citas cuentan). Con un id: sus citas y los bloqueos para
     * todos; las de otro profesional no lo ocupan.
     */
    professionalId?: string | null;
    /** Calendario de un LUGAR (salón, sala…): solo cuentan las reservas y cierres de ese lugar. */
    locationId?: string | null;
    /** Lugar donde atiende `professionalId`: sus horas extra y sus cierres también le aplican. */
    professionalLocationId?: string | null;
    weeklyHours?: WeeklyHours;
    durationMinutes?: number;
    /** Solo los primeros N huecos (ver `filterFreeSlots`). */
    limit?: number;
    /**
     * Lugar compartido de este calendario (sillón, cabina…): cuando ya hay `maxConcurrent` citas de
     * cualquier profesional de la ubicación, el hueco deja de ofrecerse aunque esta persona esté libre.
     */
    sharedPlace?: SharedPlace;
    /**
     * Laboratorio (Probar agente): cuenta también las citas de prueba como ocupadas, para que los clientes
     * simulados se vean entre sí. Las consultas reales NO lo piden: una prueba nunca consume la agenda real.
     */
    includeTest?: boolean;
    /**
     * Agrupar citas: si viene, de cada día se ofrecen primero los huecos pegados (a lo más estos
     * minutos) a una cita que ya existe. Solo al OFRECER; confirmar un horario no lo usa.
     */
    clusterGapMinutes?: number;
  }
): Promise<AvailableSlot[]> {
  const settings = opts?.settings ?? (await getSettings(organizationId));
  const now = opts?.now ?? new Date();
  const tz = settings.timezone;

  const from = opts?.fromISO ?? todayInTz(now, tz);
  const to = opts?.toISO ?? addDaysISO(from, settings.maxDaysAhead);

  // Horario extra de este calendario dentro del rango (una consulta; vacío casi siempre).
  const extraHours = (
    await listExtraHours(organizationId, {
      fromDay: from,
      toDay: to,
      scope: {
        professionalId: opts?.professionalId ?? null,
        locationId: opts?.locationId ?? null,
        professionalLocationId: opts?.professionalLocationId ?? null,
      },
    }).catch(() => [])
  ).map((r) => ({ day: r.day, start: r.start, end: r.end }));
  const slotOpts = {
    weeklyHours: opts?.weeklyHours,
    durationMinutes: opts?.durationMinutes,
    extraHours,
  };
  const filterOpts = {
    now,
    minNoticeHours: settings.minNoticeHours,
    minNoticeMinutes: settings.minNoticeMinutes ?? settings.minNoticeHours * 60,
    timezone: tz,
    bufferMinutes: settings.bufferMinutes,
  };

  // Sin límite: todo el rango (comportamiento de siempre). Con límite: se
  // generan tandas de días en orden y se corta en cuanto hay suficientes
  // huecos libres, en vez de expandir meses enteros para mostrar unos pocos.
  const limit = opts?.limit && opts.limit > 0 ? opts.limit : undefined;
  const chunkDays = limit ? 14 : Number.POSITIVE_INFINITY;
  const firstChunk = buildCandidateSlots(
    settings,
    from,
    limit ? minISO(addDaysISO(from, chunkDays - 1), to) : to,
    slotOpts
  );
  if (!limit && firstChunk.length === 0) return [];

  const { busy, anchors, placeSessions } = await getBusyIntervals(organizationId, {
    fromUtc: zonedWallClockToUtc(from, "00:00", tz) ?? new Date(0),
    toUtc:
      zonedWallClockToUtc(addDaysISO(to, 1), "00:00", tz) ??
      new Date(now.getTime() + 86_400_000 * 61),
    excludeBookingId: opts?.excludeBookingId,
    professionalId: opts?.professionalId,
    locationId: opts?.locationId,
    professionalLocationId: opts?.professionalLocationId,
    sharedPlace: opts?.sharedPlace,
    includeTest: opts?.includeTest,
  });

  // Agrupar citas: antes de cortar a `limit`, para que el corte se haga sobre lo que sí se ofrece.
  const clusterGap = opts?.clusterGapMinutes && opts.clusterGapMinutes > 0 ? opts.clusterGapMinutes : 0;
  const shared = opts?.sharedPlace;
  const freeOf = (cands: SlotUtc[], max?: number): AvailableSlot[] => {
    if (!clusterGap && !shared) return filterFreeSlots(cands, busy, { ...filterOpts, limit: max });
    let all = filterFreeSlots(cands, busy, filterOpts);
    // Lugar compartido: solo los huecos donde la cita nueva ENTRA en algún lugar de los que esta persona puede usar.
    if (shared) {
      all = all.filter((s) =>
        placeFits(placeSessions, { startUtc: s.startUtc, endUtc: s.endUtc, allowed: shared.allowed }, shared.maxConcurrent)
      );
    }
    const kept = clusterGap ? clusterSlotsByDay(all, anchors, { timezone: tz, maxGapMinutes: clusterGap }) : all;
    return max && max > 0 ? kept.slice(0, max) : kept;
  };

  if (!limit) return freeOf(firstChunk);

  const out: AvailableSlot[] = [];
  let chunkFrom = from;
  let candidates = firstChunk;
  for (;;) {
    out.push(...freeOf(candidates, limit - out.length));
    if (out.length >= limit) break;
    chunkFrom = addDaysISO(chunkFrom, chunkDays);
    if (chunkFrom > to) break;
    candidates = buildCandidateSlots(
      settings,
      chunkFrom,
      minISO(addDaysISO(chunkFrom, chunkDays - 1), to),
      slotOpts
    );
  }
  return out;
}

const minISO = (a: string, b: string) => (a <= b ? a : b);

/**
 * Re-valida que un instante concreto siga libre. Se llama AL CONFIRMAR, nunca
 * al ofrecer. `excludeBookingId` permite reprogramar sin que la propia cita se
 * bloquee a sí misma.
 *
 * Solo recalcula ±1 día alrededor del instante pedido.
 *
 * OJO: esto reduce la ventana de la carrera, no la cierra — entre este SELECT
 * y el INSERT cabe otra confirmación. Quien cierra de verdad es el índice
 * único parcial de `booking` (research D7); esto existe para dar una respuesta
 * útil (con alternativas) en el caso normal.
 */
export async function findSlot(
  organizationId: string,
  whenISO: string,
  opts?: {
    excludeBookingId?: string;
    now?: Date;
    settings?: CalendarSettings;
    professionalId?: string | null;
    locationId?: string | null;
    professionalLocationId?: string | null;
    weeklyHours?: WeeklyHours;
    durationMinutes?: number;
    /** Lugar compartido con tope de atenciones simultáneas (ver `computeAvailability`). */
    sharedPlace?: SharedPlace;
    /**
     * Laboratorio (Probar agente): cuenta también las citas de prueba como ocupadas, para que los clientes
     * simulados se vean entre sí. Las consultas reales NO lo piden: una prueba nunca consume la agenda real.
     */
    includeTest?: boolean;
  }
): Promise<AvailableSlot | null> {
  const target = Date.parse(whenISO);
  if (Number.isNaN(target)) return null;

  const settings = opts?.settings ?? (await getSettings(organizationId));
  const dayInTz = todayInTz(new Date(target), settings.timezone);

  const slots = await computeAvailability(organizationId, {
    sharedPlace: opts?.sharedPlace,
    includeTest: opts?.includeTest,
    fromISO: addDaysISO(dayInTz, -1),
    toISO: addDaysISO(dayInTz, 1),
    excludeBookingId: opts?.excludeBookingId,
    now: opts?.now,
    settings,
    professionalId: opts?.professionalId,
    locationId: opts?.locationId,
    professionalLocationId: opts?.professionalLocationId,
    weeklyHours: opts?.weeklyHours,
    durationMinutes: opts?.durationMinutes,
  });
  return slots.find((s) => Date.parse(s.startUtc) === target) ?? null;
}

export { occupies };

/** Cuánto hacia atrás se buscan bloqueos que sigan vigentes (tope de un bloqueo: 60 días). */
const BLOCK_LOOKBACK_MS = 60 * 24 * 3600 * 1000;

/**
 * Lugar con tope de atenciones simultáneas (ver `agenda_location.max_concurrent`). `allowed` = los lugares
 * concretos (1..N) que ESTA persona puede usar; null = cualquiera.
 */
export type SharedPlace = { locationId: string; maxConcurrent: number; allowed: number[] | null };

/** El lugar compartido de este profesional, si su ubicación tiene tope; undefined = sin límite (como siempre). */
export function sharedPlaceOf(
  pro: Pick<Professional, "locationId"> & { placeNumbers?: number[] | null },
  locationsById: Map<string, AgendaLocation>
): SharedPlace | undefined {
  const location = pro.locationId ? locationsById.get(pro.locationId) : undefined;
  if (!location || !location.maxConcurrent || location.maxConcurrent < 1) return undefined;
  return {
    locationId: location.id,
    maxConcurrent: location.maxConcurrent,
    allowed: normalizePlaceNumbers(pro.placeNumbers, location.maxConcurrent),
  };
}

/** Minutos de margen para «pegada a otra cita»: una vuelta de la rejilla más el descanso. */
export function clusterGapFor(settings: CalendarSettings): number | undefined {
  if (!settings.clusterBookings) return undefined;
  return Math.max(30, settings.slotMinutes + settings.bufferMinutes);
}

async function getBusyIntervals(
  organizationId: string,
  input: {
    fromUtc: Date;
    toUtc: Date;
    excludeBookingId?: string;
    professionalId?: string | null;
    locationId?: string | null;
    professionalLocationId?: string | null;
    sharedPlace?: SharedPlace;
    includeTest?: boolean;
  }
): Promise<{ busy: SlotUtc[]; anchors: SlotUtc[]; placeSessions: PlaceBooking[] }> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.booking.id,
      kind: schema.booking.kind,
      scheduledAt: schema.booking.scheduledAt,
      durationMinutes: schema.booking.durationMinutes,
      professionalId: schema.booking.professionalId,
      locationId: schema.booking.locationId,
    })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          // Canceladas y no-show liberan el hueco.
          inArray(schema.booking.status, ["agendada", "realizada"]),
          // Sandbox: una cita de prueba no consume la agenda real (salvo en el Laboratorio, donde las pruebas se ven entre sí).
          ...(input.includeTest ? [] : [eq(schema.booking.isTest, false)]),
          // Un bloqueo de varios días (vacaciones) que empezó ANTES del rango sigue ocupando: se mira hacia atrás.
          gte(schema.booking.scheduledAt, new Date(input.fromUtc.getTime() - BLOCK_LOOKBACK_MS)),
          lte(schema.booking.scheduledAt, input.toUtc)
        )
      )
    );

  const toInterval = (r: { scheduledAt: Date; durationMinutes: number }): SlotUtc => ({
    startUtc: r.scheduledAt.toISOString(),
    endUtc: new Date(r.scheduledAt.getTime() + r.durationMinutes * 60_000).toISOString(),
  });
  // Lo que ya terminó antes del rango no ocupa nada.
  const stillRelevant = (iv: SlotUtc) => Date.parse(iv.endUtc) > input.fromUtc.getTime();

  const live = rows.filter((r) => r.id !== input.excludeBookingId);
  const busy = live
    .filter((r) => occupies(r, {
        professionalId: input.professionalId,
        locationId: input.locationId,
        professionalLocationId: input.professionalLocationId,
      }))
    .map(toInterval)
    .filter(stillRelevant);

  // Citas de PERSONAS que pasan en el lugar compartido (de cualquier profesional de esa ubicación), cada una con
  // los lugares concretos que su profesional puede usar: con eso se decide si la nueva cabe (ver `placeFits`).
  let placeSessions: typeof live = [];
  let placeBookings: PlaceBooking[] = [];
  if (input.sharedPlace) {
    const shared = input.sharedPlace;
    const members = await db
      .select({ id: schema.agendaProfessional.id, placeNumbers: schema.agendaProfessional.placeNumbers })
      .from(schema.agendaProfessional)
      .where(
        scoped(
          schema.agendaProfessional.organizationId,
          organizationId,
          eq(schema.agendaProfessional.locationId, input.sharedPlace.locationId)
        )
      );
    const allowedBy = new Map(members.map((m) => [m.id, normalizePlaceNumbers(m.placeNumbers, shared.maxConcurrent)] as const));
    placeSessions = live.filter((r) => r.kind === "session" && r.professionalId !== null && allowedBy.has(r.professionalId));
    placeBookings = placeSessions
      .map((r) => ({ ...toInterval(r), allowed: allowedBy.get(r.professionalId!) ?? null }))
      .filter(stillRelevant);
  }

  // Anclas para agrupar citas: las propias (o las del calendario único) y las del lugar compartido.
  const anchorRows = new Map<string, (typeof live)[number]>();
  for (const r of live) {
    if (r.kind !== "session") continue;
    if (r.locationId !== null) continue;
    if (input.professionalId === undefined || r.professionalId === input.professionalId) anchorRows.set(r.id, r);
  }
  for (const r of placeSessions) anchorRows.set(r.id, r);
  const anchors = [...anchorRows.values()].map(toInterval).filter(stillRelevant);

  return { busy, anchors, placeSessions: placeBookings };
}

/**
 * El horario que de verdad aplica. La ubicación (sucursal, salón, campo de
 * tiro…) tiene su propio horario de apertura, independiente de la gente: un
 * agente solo atiende cuando trabaja Y el lugar está abierto, así que su
 * horario se INTERSECTA con el de su ubicación. Sin horario propio, hereda el
 * de la ubicación; sin ubicación (o sin horario ahí), el general del negocio.
 * Misma cadena en oferta y en confirmación — si no, un hueco ofrecido se
 * rechazaría solo porque `findSlotForAny` mirara otra capa distinta.
 */
export function effectiveWeeklyHours(
  pro: Professional,
  locationsById: Map<string, AgendaLocation>,
  settings: CalendarSettings
): WeeklyHours {
  const location = pro.locationId ? locationsById.get(pro.locationId) : undefined;
  if (pro.weeklyHours) {
    return location?.weeklyHours
      ? intersectWeeklyHours(pro.weeklyHours, location.weeklyHours)
      : pro.weeklyHours;
  }
  return location?.weeklyHours ?? settings.weeklyHours;
}

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const fromMinutes = (n: number): string =>
  `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Franjas donde AMBOS horarios están abiertos, día por día. */
export function intersectWeeklyHours(a: WeeklyHours, b: WeeklyHours): WeeklyHours {
  const out: WeeklyHours = {};
  for (const day of WEEKDAYS) {
    const overlap: { start: string; end: string }[] = [];
    for (const x of a[day] ?? []) {
      for (const y of b[day] ?? []) {
        const start = Math.max(toMinutes(x.start), toMinutes(y.start));
        const end = Math.min(toMinutes(x.end), toMinutes(y.end));
        if (end > start) overlap.push({ start: fromMinutes(start), end: fromMinutes(end) });
      }
    }
    if (overlap.length > 0) out[day] = overlap.sort((p, q) => p.start.localeCompare(q.start));
  }
  return out;
}

/**
 * Ajustes con los que se arma la rejilla de un LUGAR: empieza cada
 * `rentalStepMinutes` y no se agrega respiro automático entre reservas (el
 * negocio lo controla con sus horarios y cierres).
 */
function rentalSettings(settings: CalendarSettings, location: AgendaLocation): CalendarSettings {
  return { ...settings, slotMinutes: location.rentalStepMinutes, bufferMinutes: 0 };
}

/** Huecos libres para reservar un lugar con una duración dada. */
export async function computeLocationAvailability(
  organizationId: string,
  location: AgendaLocation,
  opts: {
    durationMinutes: number;
    now?: Date;
    settings?: CalendarSettings;
    fromISO?: string;
    toISO?: string;
    excludeBookingId?: string;
    limit?: number;
  }
): Promise<AvailableSlot[]> {
  const base = opts.settings ?? (await getSettings(organizationId));
  return computeAvailability(organizationId, {
    settings: rentalSettings(base, location),
    now: opts.now,
    fromISO: opts.fromISO,
    toISO: opts.toISO,
    excludeBookingId: opts.excludeBookingId,
    locationId: location.id,
    weeklyHours: location.weeklyHours ?? base.weeklyHours,
    durationMinutes: opts.durationMinutes,
    limit: opts.limit,
  });
}

/** Re-valida AL CONFIRMAR que el lugar siga libre a esa hora y con esa duración. */
export async function findSlotForLocation(
  organizationId: string,
  location: AgendaLocation,
  whenISO: string,
  opts: { durationMinutes: number; now?: Date; settings?: CalendarSettings; excludeBookingId?: string }
): Promise<AvailableSlot | null> {
  const base = opts.settings ?? (await getSettings(organizationId));
  return findSlot(organizationId, whenISO, {
    settings: rentalSettings(base, location),
    now: opts.now,
    excludeBookingId: opts.excludeBookingId,
    locationId: location.id,
    weeklyHours: location.weeklyHours ?? base.weeklyHours,
    durationMinutes: opts.durationMinutes,
  });
}

/**
 * Las reglas de agenda que de verdad aplican a UNA persona: las suyas (descanso entre citas, aviso
 * mínimo, hasta cuándo se puede agendar) y, donde no puso nada, las del negocio.
 */
export function settingsForPro(
  settings: CalendarSettings,
  pro: { bufferMinutes?: number | null; minNoticeMinutes?: number | null; maxDaysAhead?: number | null } | null | undefined
): CalendarSettings {
  if (!pro) return settings;
  const minNoticeMinutes = pro.minNoticeMinutes ?? settings.minNoticeMinutes ?? settings.minNoticeHours * 60;
  return {
    ...settings,
    bufferMinutes: pro.bufferMinutes ?? settings.bufferMinutes,
    minNoticeMinutes,
    minNoticeHours: Math.ceil(minNoticeMinutes / 60),
    maxDaysAhead: pro.maxDaysAhead ?? settings.maxDaysAhead,
  };
}

/** Un hueco libre de un profesional concreto (null = agenda de un solo calendario). */
export type ProSlot = AvailableSlot & { professionalId: string | null };

/**
 * Disponibilidad de TODA la agenda para lo que se quiere agendar.
 *
 * Sin profesionales dados de alta: el calendario único de siempre (con la
 * duración del servicio, si hay). Con profesionales: la unión de sus
 * calendarios; un horario se ofrece si AL MENOS UNO puede atenderlo, y no se
 * repite (el cliente no ve tres "10:00"; a quién le toca se decide al
 * confirmar). Si el cliente pidió a uno en particular, solo se miran sus huecos.
 */
export async function computeAvailabilityFor(
  organizationId: string,
  opts?: {
    service?: AgendaService | null;
    professionalId?: string | null;
    now?: Date;
    settings?: CalendarSettings;
    fromISO?: string;
    toISO?: string;
    excludeBookingId?: string;
    /**
     * Solo los primeros N huecos de CADA persona (se calculan por tandas de 14 días y se corta al juntar N):
     * con muchas personas, expandir un año entero por cada una es lo que vuelve lenta la oferta.
     */
    limit?: number;
    /**
     * false = NO colapsar horas repetidas: devuelve el hueco de CADA profesional
     * (ordenado). Hace falta cuando luego se elige a una persona y se le deben
     * ofrecer TODOS sus horarios, no solo los que el merge le dejó.
     */
    merge?: boolean;
    /**
     * Agrupar citas (si el negocio lo encendió en Agenda): se ofrecen primero los huecos pegados a una
     * cita del mismo día. Solo lo pide quien OFRECE horarios a un cliente que no pidió una hora o parte
     * del día; la vista del operador y las alternativas siguen viendo todo.
     */
    cluster?: boolean;
    /**
     * Primera visita: solo se miran estas personas (si ninguna da el servicio, se ignora y se ven todas). Lo pide
     * quien OFRECE horarios a un cliente nuevo cuando el negocio tiene grupo de primera visita.
     */
    onlyProfessionalIds?: string[];
    /**
     * Laboratorio (Probar agente): cuenta también las citas de prueba como ocupadas, para que los clientes
     * simulados se vean entre sí. Las consultas reales NO lo piden: una prueba nunca consume la agenda real.
     */
    includeTest?: boolean;
  }
): Promise<ProSlot[]> {
  const settings = opts?.settings ?? (await getSettings(organizationId));
  const pros = await listProfessionals(organizationId, { onlyActive: true });
  const durationMinutes = opts?.service?.durationMinutes;

  if (pros.length === 0) {
    const slots = await computeAvailability(organizationId, {
      settings,
      now: opts?.now,
      fromISO: opts?.fromISO,
      toISO: opts?.toISO,
      excludeBookingId: opts?.excludeBookingId,
      durationMinutes,
      limit: opts?.limit,
      includeTest: opts?.includeTest,
      clusterGapMinutes: opts?.cluster ? clusterGapFor(settings) : undefined,
    });
    return slots.map((s) => ({ ...s, professionalId: null }));
  }

  let candidates = professionalsForService(pros, opts?.service ?? null);
  if (opts?.professionalId) {
    candidates = candidates.filter((p) => p.id === opts.professionalId);
  }
  if (opts?.onlyProfessionalIds?.length && !opts.professionalId) {
    const group = candidates.filter((p) => opts.onlyProfessionalIds!.includes(p.id));
    if (group.length > 0) candidates = group;
  }

  const locationsById = new Map(
    (await listLocations(organizationId)).map((l) => [l.id, l] as const)
  );

  const perPro = await Promise.all(
    candidates.map(async (pro) => {
      const slots = await computeAvailability(organizationId, {
        settings: settingsForPro(settings, pro),
        now: opts?.now,
        fromISO: opts?.fromISO,
        toISO: opts?.toISO,
        excludeBookingId: opts?.excludeBookingId,
        professionalId: pro.id,
        professionalLocationId: pro.locationId,
        weeklyHours: effectiveWeeklyHours(pro, locationsById, settings),
        durationMinutes,
        limit: opts?.limit,
        sharedPlace: sharedPlaceOf(pro, locationsById),
        includeTest: opts?.includeTest,
        clusterGapMinutes: opts?.cluster ? clusterGapFor(settingsForPro(settings, pro)) : undefined,
      });
      return slots.map((s) => ({ ...s, professionalId: pro.id }));
    })
  );
  if (opts?.merge === false) {
    return perPro.flat().sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
  }
  return mergeProSlots(perPro.flat());
}

/** PURA: un solo hueco por instante (gana el primer profesional en la lista), ordenado. */
export function mergeProSlots(slots: ProSlot[]): ProSlot[] {
  const byStart = new Map<string, ProSlot>();
  for (const s of slots) {
    if (!byStart.has(s.startUtc)) byStart.set(s.startUtc, s);
  }
  return [...byStart.values()].sort(
    (a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc)
  );
}

/**
 * Re-valida AL CONFIRMAR que el instante siga libre y decide QUIÉN atiende:
 * el profesional pedido si lo hay; si no, el que tenga menos citas ese día
 * (así el trabajo se reparte en vez de cargarle todo al primero de la lista).
 */
export async function findSlotForAny(
  organizationId: string,
  whenISO: string,
  opts?: {
    service?: AgendaService | null;
    professionalId?: string | null;
    excludeBookingId?: string;
    now?: Date;
    settings?: CalendarSettings;
    /** Cliente que agenda: para el modo «su profesional de siempre». */
    contactId?: string | null;
    /**
     * Primera visita (cliente nuevo sin persona pedida): solo se escoge entre este grupo y por turnos («una y una»).
     * Si nadie del grupo da el servicio, se ignora.
     */
    firstVisitPoolIds?: string[];
    /**
     * Laboratorio (Probar agente): cuenta también las citas de prueba como ocupadas, para que los clientes
     * simulados se vean entre sí. Las consultas reales NO lo piden: una prueba nunca consume la agenda real.
     */
    includeTest?: boolean;
  }
): Promise<{ slot: AvailableSlot; professionalId: string | null } | null> {
  const target = Date.parse(whenISO);
  if (Number.isNaN(target)) return null;
  const settings = opts?.settings ?? (await getSettings(organizationId));
  const dayInTz = todayInTz(new Date(target), settings.timezone);
  const pros = await listProfessionals(organizationId, { onlyActive: true });
  const durationMinutes = opts?.service?.durationMinutes;

  if (pros.length === 0) {
    const slot = await findSlot(organizationId, whenISO, {
      settings,
      now: opts?.now,
      excludeBookingId: opts?.excludeBookingId,
      durationMinutes,
      includeTest: opts?.includeTest,
    });
    return slot ? { slot, professionalId: null } : null;
  }

  let candidates: Professional[] = professionalsForService(pros, opts?.service ?? null);
  if (opts?.professionalId) candidates = candidates.filter((p) => p.id === opts.professionalId);
  const firstVisitPool = !opts?.professionalId && opts?.firstVisitPoolIds?.length ? opts.firstVisitPoolIds : null;
  if (firstVisitPool) {
    const group = candidates.filter((p) => firstVisitPool.includes(p.id));
    if (group.length > 0) candidates = group;
  }

  const locationsById = new Map(
    (await listLocations(organizationId)).map((l) => [l.id, l] as const)
  );

  const free: { pro: Professional; slot: AvailableSlot }[] = [];
  for (const pro of candidates) {
    const slot = await findSlot(organizationId, whenISO, {
      settings: settingsForPro(settings, pro),
      now: opts?.now,
      excludeBookingId: opts?.excludeBookingId,
      professionalId: pro.id,
      professionalLocationId: pro.locationId,
      weeklyHours: effectiveWeeklyHours(pro, locationsById, settings),
      durationMinutes,
      sharedPlace: sharedPlaceOf(pro, locationsById),
      includeTest: opts?.includeTest,
    });
    if (slot) free.push({ pro, slot });
  }
  if (free.length === 0) return null;
  if (free.length === 1) return { slot: free[0]!.slot, professionalId: free[0]!.pro.id };

  // Cliente nuevo con grupo de primera visita: quien lleva más tiempo sin recibir un cliente nuevo (una y una).
  if (firstVisitPool && free.every((f) => firstVisitPool.includes(f.pro.id))) {
    const last = await lastFirstVisitPerProfessional(organizationId, { includeTest: opts?.includeTest });
    const pickId = pickFirstVisitProfessional(free.map((f) => f.pro.id), firstVisitPool, last);
    const hit = free.find((f) => f.pro.id === pickId);
    if (hit) return { slot: hit.slot, professionalId: hit.pro.id };
  }

  const mode = await getBookingAssignMode(organizationId);
  if (mode === "aleatorio") {
    const pick = free[Math.floor(Math.random() * free.length)]!;
    return { slot: pick.slot, professionalId: pick.pro.id };
  }
  if (mode === "turnos") {
    // Quien lleva más tiempo sin que le agenden una cita (los que nunca, primero).
    const last = await lastBookingPerProfessional(organizationId, { includeTest: opts?.includeTest });
    free.sort((a, b) => (last.get(a.pro.id) ?? 0) - (last.get(b.pro.id) ?? 0));
    return { slot: free[0]!.slot, professionalId: free[0]!.pro.id };
  }
  if (mode === "orden") {
    // `free` conserva el orden de la lista de profesionales (prioridad fija).
    return { slot: free[0]!.slot, professionalId: free[0]!.pro.id };
  }
  if (mode === "cliente_habitual" && opts?.contactId) {
    // Continuidad: quien ya atendió a este cliente, si está libre a esa hora.
    const habitual = await lastProfessionalOfContact(organizationId, opts.contactId);
    const hit = habitual ? free.find((f) => f.pro.id === habitual) : undefined;
    if (hit) return { slot: hit.slot, professionalId: hit.pro.id };
  }
  const last = await lastBookingPerProfessional(organizationId, { includeTest: opts?.includeTest });
  let load: Map<string, number>;
  if (mode === "menos_citas_semana") {
    // Reparto parejo en la semana (lunes a domingo del día de la cita).
    const weekday = weekdayKeyOf(dayInTz, settings.timezone);
    const offset = Math.max(0, WEEKDAYS.indexOf(weekday ?? "mon"));
    const from = addDaysISO(dayInTz, -offset);
    load = await bookingsPerProfessionalInRange(organizationId, from, addDaysISO(from, 7), settings.timezone, { includeTest: opts?.includeTest });
  } else if (mode === "menos_tiempo_dia") {
    // Cuenta minutos y no citas: un servicio largo pesa más que uno corto.
    load = await bookingsPerProfessionalInRange(
      organizationId,
      dayInTz,
      addDaysISO(dayInTz, 1),
      settings.timezone,
      { minutes: true, includeTest: opts?.includeTest }
    );
  } else {
    load = await bookingsPerProfessionalOnDay(organizationId, dayInTz, settings.timezone, { includeTest: opts?.includeTest });
  }
  const ordered = sortByLoadThenIdle(free, (f) => f.pro.id, load, last);
  return { slot: ordered[0]!.slot, professionalId: ordered[0]!.pro.id };
}

/** Quien atendió por última vez a este cliente (citas no canceladas, de sesión). */
export async function lastProfessionalOfContact(organizationId: string, contactId: string): Promise<string | null> {
  const rows = await getDb()
    .select({ professionalId: schema.booking.professionalId })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.contactId, contactId),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.isTest, false),
          inArray(schema.booking.status, ["agendada", "realizada"]),
          isNotNull(schema.booking.professionalId)
        )
      )
    )
    .orderBy(desc(schema.booking.scheduledAt))
    .limit(1);
  return rows[0]?.professionalId ?? null;
}

/** Citas (o minutos) por profesional en [fromISO, toISO) en la zona del negocio. */
async function bookingsPerProfessionalInRange(
  organizationId: string,
  fromISO: string,
  toISO: string,
  tz: string,
  opts?: { minutes?: boolean; includeTest?: boolean }
): Promise<Map<string, number>> {
  const from = zonedWallClockToUtc(fromISO, "00:00", tz) ?? new Date(0);
  const to = zonedWallClockToUtc(toISO, "00:00", tz) ?? new Date();
  const rows = await getDb()
    .select({ professionalId: schema.booking.professionalId, minutes: schema.booking.durationMinutes })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          inArray(schema.booking.status, ["agendada", "realizada"]),
          ...(opts?.includeTest ? [] : [eq(schema.booking.isTest, false)]),
          eq(schema.booking.kind, "session"),
          gte(schema.booking.scheduledAt, from),
          lt(schema.booking.scheduledAt, to)
        )
      )
    );
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.professionalId) out.set(r.professionalId, (out.get(r.professionalId) ?? 0) + (opts?.minutes ? r.minutes : 1));
  }
  return out;
}

/**
 * PURA: orden de preferencia entre profesionales para «menos citas ese día».
 * Gana quien tiene menos citas ese día; en empate, quien lleva MÁS tiempo sin que le
 * agenden (los que nunca, primero); si siguen empatados, el orden de la lista. Sin el
 * segundo criterio, con la misma carga siempre ganaba el primero de la lista.
 */
export function sortByLoadThenIdle<T>(
  items: T[],
  idOf: (t: T) => string,
  load: Map<string, number>,
  lastBookedAt: Map<string, number>
): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ida = idOf(a.item);
      const idb = idOf(b.item);
      return (
        (load.get(ida) ?? 0) - (load.get(idb) ?? 0) ||
        (lastBookedAt.get(ida) ?? 0) - (lastBookedAt.get(idb) ?? 0) ||
        a.index - b.index
      );
    })
    .map((x) => x.item);
}

export async function getBookingAssignMode(organizationId: string): Promise<string> {
  const rows = await getDb()
    .select({ mode: schema.organization.bookingAssignMode })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return rows[0]?.mode ?? "menos_citas_dia";
}

async function lastBookingPerProfessional(
  organizationId: string,
  opts?: { includeTest?: boolean }
): Promise<Map<string, number>> {
  const rows = await getDb()
    .select({
      professionalId: schema.booking.professionalId,
      last: sql<Date>`max(${schema.booking.createdAt})`,
    })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          ...(opts?.includeTest ? [] : [eq(schema.booking.isTest, false)]),
          eq(schema.booking.kind, "session"),
          isNotNull(schema.booking.professionalId)
        )
      )
    )
    .groupBy(schema.booking.professionalId);
  const out = new Map<string, number>();
  for (const r of rows) if (r.professionalId) out.set(r.professionalId, new Date(r.last).getTime());
  return out;
}

async function bookingsPerProfessionalOnDay(
  organizationId: string,
  dayISO: string,
  tz: string,
  opts?: { includeTest?: boolean }
): Promise<Map<string, number>> {
  const from = zonedWallClockToUtc(dayISO, "00:00", tz) ?? new Date(0);
  const to = zonedWallClockToUtc(addDaysISO(dayISO, 1), "00:00", tz) ?? new Date();
  const rows = await getDb()
    .select({ professionalId: schema.booking.professionalId })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          inArray(schema.booking.status, ["agendada", "realizada"]),
          ...(opts?.includeTest ? [] : [eq(schema.booking.isTest, false)]),
          eq(schema.booking.kind, "session"),
          gte(schema.booking.scheduledAt, from),
          lt(schema.booking.scheduledAt, to)
        )
      )
    );
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.professionalId) out.set(r.professionalId, (out.get(r.professionalId) ?? 0) + 1);
  }
  return out;
}
