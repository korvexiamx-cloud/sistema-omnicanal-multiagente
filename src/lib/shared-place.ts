import { todayInTz, type SlotUtc } from "@/lib/time/slots";

/**
 * Lugar compartido (sillón, cabina, rampa…) y citas agrupadas. Parte PURA y
 * probada (tests/unit/shared-place.test.ts); la consulta a la base vive en
 * `server/agenda/availability.ts`.
 */

/** Tope razonable de atenciones simultáneas por ubicación (más allá ya no es «un lugar»). */
export const MAX_CONCURRENT_LIMIT = 50;

/** Valor guardado → número válido o null (null = sin límite, como siempre). */
export function normalizeMaxConcurrent(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(n, MAX_CONCURRENT_LIMIT);
}

/**
 * Tramos de tiempo donde ya coinciden `max` atenciones: en ellos el lugar no
 * admite otra. Una cita que termina justo cuando otra empieza no se traslapa.
 */
export function saturatedIntervals(intervals: SlotUtc[], max: number): SlotUtc[] {
  if (!Number.isFinite(max) || max < 1 || intervals.length < max) return [];
  const events: { t: number; d: 1 | -1 }[] = [];
  for (const iv of intervals) {
    const s = Date.parse(iv.startUtc);
    const e = Date.parse(iv.endUtc);
    if (!(e > s)) continue;
    events.push({ t: s, d: 1 }, { t: e, d: -1 });
  }
  // Al mismo instante primero se cierran las que terminan.
  events.sort((a, b) => a.t - b.t || a.d - b.d);
  const out: SlotUtc[] = [];
  let count = 0;
  let from: number | null = null;
  for (const ev of events) {
    const before = count;
    count += ev.d;
    if (before < max && count >= max) {
      from = ev.t;
    } else if (before >= max && count < max && from !== null) {
      out.push({ startUtc: new Date(from).toISOString(), endUtc: new Date(ev.t).toISOString() });
      from = null;
    }
  }
  return out;
}

/** ¿Cuántas de estas citas se traslapan con [startUtc, endUtc)? Lo usa la revalidación al confirmar. */
export function overlapCount(intervals: SlotUtc[], startUtc: string, endUtc: string): number {
  const s = Date.parse(startUtc);
  const e = Date.parse(endUtc);
  let n = 0;
  for (const iv of intervals) {
    if (Date.parse(iv.startUtc) < e && Date.parse(iv.endUtc) > s) n++;
  }
  return n;
}

/**
 * Agrupar citas: de cada día se ofrecen primero los huecos PEGADOS a una cita
 * que ya existe (empiezan donde termina otra, o terminan donde empieza otra,
 * con un margen de `maxGapMinutes`). Así una persona del equipo no acaba con una cita a
 * las 10 y otra a las 5.
 *
 * Nunca deja un día sin horarios: si ese día no hay citas, o ningún hueco queda
 * pegado, se conservan todos los de ese día. El orden de entrada se respeta.
 */
export function clusterSlotsByDay<T extends SlotUtc>(
  slots: T[],
  anchors: SlotUtc[],
  opts: { timezone: string; maxGapMinutes: number }
): T[] {
  if (slots.length === 0 || anchors.length === 0) return slots;
  const gap = Math.max(0, opts.maxGapMinutes) * 60_000;

  const anchorsByDay = new Map<string, { s: number; e: number }[]>();
  for (const a of anchors) {
    const s = Date.parse(a.startUtc);
    const e = Date.parse(a.endUtc);
    if (!(e > s)) continue;
    const day = todayInTz(new Date(s), opts.timezone);
    const list = anchorsByDay.get(day) ?? [];
    list.push({ s, e });
    anchorsByDay.set(day, list);
  }

  const dayOf = (slot: T) => todayInTz(new Date(slot.startUtc), opts.timezone);
  const adjacent = (slot: T, list: { s: number; e: number }[]) => {
    const s = Date.parse(slot.startUtc);
    const e = Date.parse(slot.endUtc);
    return list.some((a) => (s >= a.e && s - a.e <= gap) || (e <= a.s && a.s - e <= gap));
  };

  // Por día: los pegados, o todos si ninguno lo está.
  const keep = new Set<T>();
  const byDay = new Map<string, T[]>();
  for (const slot of slots) {
    const day = dayOf(slot);
    const list = byDay.get(day) ?? [];
    list.push(slot);
    byDay.set(day, list);
  }
  for (const [day, daySlots] of byDay) {
    const dayAnchors = anchorsByDay.get(day);
    if (!dayAnchors || dayAnchors.length === 0) {
      daySlots.forEach((s) => keep.add(s));
      continue;
    }
    const close = daySlots.filter((s) => adjacent(s, dayAnchors));
    (close.length > 0 ? close : daySlots).forEach((s) => keep.add(s));
  }
  return slots.filter((s) => keep.has(s));
}

/**
 * Lugares concretos (sillón 1, sillón 2…): cada persona puede usar solo algunos.
 * `allowed` = números de lugar (1..N) que puede usar; null = cualquiera.
 */
export type PlaceBooking = { startUtc: string; endUtc: string; allowed: number[] | null };

/** Lugares marcados → enteros únicos dentro de 1..max, ordenados; vacío o ninguno válido = null (cualquiera). */
export function normalizePlaceNumbers(raw: unknown, max: number = MAX_CONCURRENT_LIMIT): number[] | null {
  if (!Array.isArray(raw)) return null;
  const out = [
    ...new Set(
      raw.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n >= 1 && n <= max)
    ),
  ].sort((a, b) => a - b);
  return out.length > 0 ? out : null;
}

const strictOverlap = (a: PlaceBooking, b: PlaceBooking) =>
  Date.parse(a.startUtc) < Date.parse(b.endUtc) && Date.parse(b.startUtc) < Date.parse(a.endUtc);

/** Máximo de atenciones simultáneas del conjunto. */
function maxConcurrency(items: PlaceBooking[]): number {
  const events: { t: number; d: 1 | -1 }[] = [];
  for (const it of items) {
    const s = Date.parse(it.startUtc);
    const e = Date.parse(it.endUtc);
    if (e > s) events.push({ t: s, d: 1 }, { t: e, d: -1 });
  }
  events.sort((a, b) => a.t - b.t || a.d - b.d);
  let cur = 0;
  let max = 0;
  for (const ev of events) {
    cur += ev.d;
    if (cur > max) max = cur;
  }
  return max;
}

/** Cota de estados del acomodo; si se rebasa se cae al conteo simple (más permisivo, nunca bloquea de más). */
const MAX_PLACEMENT_STATES = 5000;

/**
 * ¿Cabe `candidate` en un lugar de `places`, dado lo que ya hay? Cabe si existe UN acomodo de TODAS las citas
 * encimadas (incluida la nueva) en lugares distintos, respetando los lugares que cada persona puede usar. Mirar
 * solo «cuántas hay a la vez» no basta: dos personas que solo usan el sillón 2 no pueden coincidir aunque el
 * sillón 1 esté libre. Sin restricciones se reduce al conteo simple.
 */
export function placeFits(existing: PlaceBooking[], candidate: PlaceBooking, places: number): boolean {
  if (!Number.isFinite(places) || places < 1) return true;
  if (!(Date.parse(candidate.endUtc) > Date.parse(candidate.startUtc))) return true;

  // Componente: la cita nueva y todo lo que se le encima, de forma transitiva.
  const component: PlaceBooking[] = [candidate];
  const pending = existing.filter((e) => Date.parse(e.endUtc) > Date.parse(e.startUtc));
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      const e = pending[i]!;
      if (component.some((c) => strictOverlap(c, e))) {
        component.push(e);
        pending.splice(i, 1);
        grew = true;
      }
    }
  }

  const restricted = component.some((c) => c.allowed !== null);
  if (!restricted) return maxConcurrency(component) <= places;

  const all = Array.from({ length: places }, (_, i) => i + 1);
  const items = [...component].sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
  let states = new Map<string, number[]>([["", Array.from({ length: places }, () => Number.NEGATIVE_INFINITY)]]);
  for (const it of items) {
    const start = Date.parse(it.startUtc);
    const end = Date.parse(it.endUtc);
    const chairs = (it.allowed ?? all).filter((n) => n >= 1 && n <= places);
    const usable = chairs.length > 0 ? chairs : all;
    const next = new Map<string, number[]>();
    for (const free of states.values()) {
      for (const chair of usable) {
        if (free[chair - 1]! <= start) {
          const moved = free.slice();
          moved[chair - 1] = end;
          next.set(moved.join("|"), moved);
        }
      }
    }
    if (next.size === 0) return false;
    if (next.size > MAX_PLACEMENT_STATES) return maxConcurrency(component) <= places;
    states = next;
  }
  return true;
}
