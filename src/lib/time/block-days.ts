import { zonedWallClockToUtc } from "@/lib/time/slots";

/** Tope de días de un bloqueo de días completos (un año). */
export const MAX_BLOCK_DAYS = 366;

type WholeDay = { day: string; startUtc: string; minutes: number };

/** Suma `n` días a una fecha ISO (YYYY-MM-DD) sin pasar por zonas horarias. */
export function addIsoDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * Los días completos de `from` a `to` (ambos inclusive) en la zona del negocio: cada día
 * empieza a las 00:00 locales y dura hasta las 00:00 del siguiente — 1440 min, pero 1380 o
 * 1500 el día que cambia la hora. Devuelve `null` si el rango no es válido o pasa del tope.
 */
export function wholeDaysBetween(from: string, to: string, tz: string): WholeDay[] | null {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from) || !re.test(to) || to < from) return null;
  const out: WholeDay[] = [];
  for (let day = from; day <= to; day = addIsoDays(day, 1)) {
    if (out.length >= MAX_BLOCK_DAYS) return null;
    const start = zonedWallClockToUtc(day, "00:00", tz);
    const next = zonedWallClockToUtc(addIsoDays(day, 1), "00:00", tz);
    if (!start || !next) return null;
    out.push({ day, startUtc: start.toISOString(), minutes: Math.round((next.getTime() - start.getTime()) / 60_000) });
  }
  return out;
}
