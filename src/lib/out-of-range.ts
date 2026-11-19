/**
 * ¿Lo que pidió el cliente cae FUERA del horario del negocio? (aviso al dueño de intentos de agendar fuera de rango).
 * Parte pura: recibe las franjas en que se atiende ese día (horario semanal + horario extra, ya unidas) y las horas a
 * las que puede referirse lo que escribió el cliente. Que un horario esté ocupado NO es estar fuera de rango.
 */

type DayInterval = { start: string; end: string };

type OutOfRangeReason = "closed_day" | "outside_hours";

/**
 * - `closed_day`: ese día no se atiende (sin franjas).
 * - `outside_hours`: se atiende, pero NINGUNA de las horas que pudo decir cae dentro de una franja.
 * - null: dentro de rango (o el cliente no dijo una hora y el día sí abre).
 */
export function outOfRangeReason(intervals: DayInterval[], targets: ReadonlySet<string> | null): OutOfRangeReason | null {
  if (intervals.length === 0) return "closed_day";
  if (!targets || targets.size === 0) return null;
  const inside = [...targets].some((t) => intervals.some((iv) => t >= iv.start && t < iv.end));
  return inside ? null : "outside_hours";
}

/** «HH:MM» → «9:00 pm» para el aviso (formato de 12 h, como se habla). */
export function clockLabel(hhmm: string): string {
  const [h = "0", m = "00"] = hhmm.split(":");
  const hour = Number(h);
  const period = hour >= 12 ? "pm" : "am";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${m} ${period}`;
}

/**
 * De varias lecturas posibles de «a las 8» (8 am u 8 pm) se muestra la más probable para un negocio: la de mañana si
 * es 6–11 y la de tarde/noche si es 12–23 o 1–5. Solo es texto del aviso, no cambia la decisión.
 */
export function mostLikely(targets: ReadonlySet<string>): string | null {
  const list = [...targets].sort();
  if (list.length === 0) return null;
  return list.find((t) => t >= "06:00" && t < "12:00") ?? list[list.length - 1] ?? null;
}

/**
 * Evita avisar mil veces por el mismo cliente: una clave solo vuelve a pasar tras `ttlMs`. El mapa es del proceso (se
 * pierde al reiniciar: peor caso, un aviso repetido).
 */
export function createThrottle(ttlMs: number, max = 2000) {
  const seen = new Map<string, number>();
  return (key: string, now: number = Date.now()): boolean => {
    const last = seen.get(key);
    if (last !== undefined && now - last < ttlMs) return false;
    seen.set(key, now);
    if (seen.size > max) {
      for (const [k, t] of seen) if (now - t >= ttlMs) seen.delete(k);
    }
    return true;
  };
}
