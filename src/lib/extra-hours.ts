import { z } from "zod";

/**
 * Horario EXTRA: franjas puntuales (un día, o varios) en que alguien atiende fuera de su horario semanal — una
 * guardia, un sábado de campaña, abrir un lugar un día que normalmente está cerrado. Se SUMAN al horario semanal, no lo
 * reemplazan. La parte pura (reglas y unión de franjas) vive aquí para probarla sin BD.
 */

const EXTRA_HOURS_MAX_DAYS = 62;
const EXTRA_HOURS_MIN_MINUTES = 15;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const extraHoursInputSchema = z.object({
  /** Primer día (YYYY-MM-DD) en la zona del negocio y, si son varios, el último (inclusive). */
  day: z.string().regex(ISO_DAY),
  endDay: z.string().regex(ISO_DAY).optional(),
  startTime: z.string().regex(HHMM),
  endTime: z.string().regex(HHMM),
  /** Una persona, un lugar, o ninguno = todo el negocio. */
  professionalId: z.string().min(1).nullish(),
  locationId: z.string().min(1).nullish(),
  notes: z.string().trim().max(200).nullish(),
});
export type ExtraHoursInput = z.infer<typeof extraHoursInputSchema>;

export type ExtraHourRow = {
  id: string;
  day: string;
  start: string;
  end: string;
  professionalId: string | null;
  locationId: string | null;
  notes: string | null;
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** null = válido; si no, el motivo en español. */
export function extraWindowError(startTime: string, endTime: string): string | null {
  if (!HHMM.test(startTime) || !HHMM.test(endTime)) return "Las horas no son válidas";
  if (toMin(endTime) - toMin(startTime) < EXTRA_HOURS_MIN_MINUTES) {
    return `El horario extra debe durar al menos ${EXTRA_HOURS_MIN_MINUTES} minutos y terminar el mismo día`;
  }
  return null;
}

/** Suma `n` días a una fecha YYYY-MM-DD sin zonas horarias. */
function addDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Todos los días de [day, endDay] (inclusive). Vacío si el rango es inválido o pasa del máximo. */
export function extraDaysOf(day: string, endDay?: string | null): string[] {
  const last = endDay ?? day;
  if (!ISO_DAY.test(day) || !ISO_DAY.test(last) || last < day) return [];
  const out: string[] = [];
  for (let d = day; d <= last; d = addDay(d, 1)) {
    out.push(d);
    if (out.length > EXTRA_HOURS_MAX_DAYS) return [];
  }
  return out;
}

type Interval = { start: string; end: string };

/** Une franjas que se tocan o se encimen: «09:00–10:00» + «09:30–11:00» = «09:00–11:00». Ordenadas. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const spans = list
    .map((i) => [toMin(i.start), toMin(i.end)] as [number, number])
    .filter(([a, z]) => Number.isFinite(a) && Number.isFinite(z) && z > a)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [a, z] of spans) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], z);
    else merged.push([a, z]);
  }
  return merged.map(([a, z]) => ({ start: fromMin(a), end: fromMin(z) }));
}

/** Horario de ese día: el semanal MÁS las franjas extra de esa fecha, ya unidas. */
export function dayIntervalsWithExtra(weekly: Interval[], extras: { day: string; start: string; end: string }[], day: string): Interval[] {
  const add = extras.filter((e) => e.day === day).map((e) => ({ start: e.start, end: e.end }));
  return add.length === 0 ? weekly : mergeIntervals([...weekly, ...add]);
}
