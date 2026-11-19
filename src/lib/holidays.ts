import { addIsoDays } from "@/lib/time/block-days";

/**
 * Días festivos de México (parte PURA y probada, tests/unit/dias-festivos.test.ts).
 *
 * - Oficiales: los de descanso obligatorio de la Ley Federal del Trabajo (art. 74).
 * - Frecuentes: los que muchos negocios cierran aunque la ley no lo exija (Semana Santa, Nochebuena…). Cada negocio
 *   elige cuáles cierra; nada se cierra solo.
 *
 * Fechas como YYYY-MM-DD (un día de calendario no depende de la zona horaria).
 */

export type Holiday = { date: string; name: string; official: boolean };

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** El n-ésimo `weekday` (0 = domingo … 6 = sábado) de un mes (month 1-12). */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1, 12)).getUTCDay();
  const day = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return iso(year, month, day);
}

/** Domingo de Pascua (algoritmo gregoriano anónimo). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/** Los festivos de un año (oficiales y frecuentes), ordenados por fecha. */
export function holidaysMx(year: number): Holiday[] {
  const easter = easterSunday(year);
  const list: Holiday[] = [
    { date: iso(year, 1, 1), name: "Año Nuevo", official: true },
    { date: nthWeekday(year, 2, 1, 1), name: "Día de la Constitución", official: true },
    { date: nthWeekday(year, 3, 1, 3), name: "Natalicio de Benito Juárez", official: true },
    { date: addIsoDays(easter, -3), name: "Jueves Santo", official: false },
    { date: addIsoDays(easter, -2), name: "Viernes Santo", official: false },
    { date: iso(year, 5, 1), name: "Día del Trabajo", official: true },
    { date: iso(year, 5, 10), name: "Día de las Madres", official: false },
    { date: iso(year, 9, 16), name: "Día de la Independencia", official: true },
    { date: iso(year, 11, 2), name: "Día de Muertos", official: false },
    { date: nthWeekday(year, 11, 1, 3), name: "Día de la Revolución", official: true },
    { date: iso(year, 12, 12), name: "Día de la Virgen de Guadalupe", official: false },
    { date: iso(year, 12, 24), name: "Nochebuena", official: false },
    { date: iso(year, 12, 25), name: "Navidad", official: true },
    { date: iso(year, 12, 31), name: "Fin de año", official: false },
  ];
  // Transmisión del Poder Ejecutivo Federal: cada 6 años (2024, 2030…).
  if (year >= 2024 && (year - 2024) % 6 === 0) {
    list.push({ date: iso(year, 12, 1), name: "Transmisión del Poder Ejecutivo", official: true });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/** Los festivos entre dos fechas (inclusive), de uno o más años. */
export function holidaysBetween(fromDay: string, toDay: string): Holiday[] {
  const y1 = Number(fromDay.slice(0, 4));
  const y2 = Number(toDay.slice(0, 4));
  const out: Holiday[] = [];
  for (let y = y1; y <= y2; y++) out.push(...holidaysMx(y));
  return out.filter((h) => h.date >= fromDay && h.date <= toDay);
}

/** Tope de días que se cierran de una vez desde la pantalla (un periodo de vacaciones, una temporada). */
export const MAX_CLOSE_RANGE_DAYS = 60;

/**
 * Los días de `from` a `to` (inclusive, YYYY-MM-DD). Sin `to`, solo `from`. null si alguna fecha no es válida,
 * `to` es anterior a `from` o el periodo pasa del tope.
 */
export function expandDayRange(from: string, to?: string | null, max = MAX_CLOSE_RANGE_DAYS): string[] | null {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const end = to && to.trim() ? to : from;
  if (!re.test(from) || !re.test(end) || end < from) return null;
  const out: string[] = [];
  for (let d = from; d <= end; d = addIsoDays(d, 1)) {
    if (out.length >= max) return null;
    out.push(d);
  }
  return out;
}
