import { isValidClock, type Interval, type WeekdayKey } from "@/lib/time/slots";

/**
 * Lógica pura de la agenda de una persona (horario por día, descansos,
 * encaje de una cita en el horario). Compartida entre el servidor (aviso de
 * citas afectadas) y el editor del perfil.
 */

export type WeeklyHours = Partial<Record<WeekdayKey, Interval[]>>;

export const DAY_KEYS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export const DAY_LABEL: Record<WeekdayKey, string> = {
  mon: "Lunes",
  tue: "Martes",
  wed: "Miércoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "Sábado",
  sun: "Domingo",
};

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const fromMinutes = (n: number): string =>
  `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Tope de un bloqueo (vacaciones, descanso largo): coincide con la búsqueda hacia atrás de la disponibilidad. */
export const BLOCK_MAX_DAYS = 60;

/**
 * ¿La cita cabe completa dentro de UN solo tramo abierto de ese día? Una cita
 * que cruza un descanso (hueco entre dos tramos) NO cabe.
 */
export function fitsHours(
  hours: WeeklyHours,
  day: WeekdayKey,
  startMinutes: number,
  durationMinutes: number
): boolean {
  const end = startMinutes + durationMinutes;
  return (hours[day] ?? []).some((iv) => toMinutes(iv.start) <= startMinutes && end <= toMinutes(iv.end));
}

/**
 * Parte los tramos de los días indicados para dejar un descanso (p. ej. la
 * comida 14:00–15:00). Lo que queda fuera del tramo abierto no cambia; un
 * tramo que no toca el descanso se conserva igual.
 */
export function applyBreak(
  hours: WeeklyHours,
  brk: { start: string; end: string },
  days: WeekdayKey[] = DAY_KEYS
): WeeklyHours {
  const bs = toMinutes(brk.start);
  const be = toMinutes(brk.end);
  if (!(bs < be)) return hours;
  const out: WeeklyHours = { ...hours };
  for (const d of days) {
    const list = hours[d];
    if (!list || list.length === 0) continue;
    const next: Interval[] = [];
    for (const iv of list) {
      const s = toMinutes(iv.start);
      const e = toMinutes(iv.end);
      if (be <= s || bs >= e) {
        next.push(iv);
        continue;
      }
      if (s < bs) next.push({ start: iv.start, end: fromMinutes(bs) });
      if (be < e) next.push({ start: fromMinutes(be), end: iv.end });
    }
    out[d] = next;
  }
  return out;
}

/** Valida los tramos de un horario: HH:mm, inicio < fin y sin traslapes dentro del día. */
export function validateHours(hours: WeeklyHours): string | null {
  for (const d of DAY_KEYS) {
    const list = [...(hours[d] ?? [])].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
    for (let i = 0; i < list.length; i++) {
      const iv = list[i]!;
      if (!isValidClock(iv.start) || !isValidClock(iv.end, true)) return `${DAY_LABEL[d]}: hora inválida`;
      if (toMinutes(iv.start) >= toMinutes(iv.end)) return `${DAY_LABEL[d]}: la hora de cierre debe ser después de la apertura`;
      const prev = list[i - 1];
      if (prev && toMinutes(iv.start) < toMinutes(prev.end)) return `${DAY_LABEL[d]}: dos tramos se traslapan`;
    }
  }
  return null;
}

/** «Lun–Vie 09:00–14:00, 15:00–18:00 · Sáb 09:00–13:00». */
export function summarizeHours(h: WeeklyHours): string {
  const short: Record<WeekdayKey, string> = { mon: "Lun", tue: "Mar", wed: "Mié", thu: "Jue", fri: "Vie", sat: "Sáb", sun: "Dom" };
  const key = (d: WeekdayKey) => (h[d] ?? []).map((iv) => `${iv.start}–${iv.end}`).join(", ");
  const parts: string[] = [];
  let i = 0;
  while (i < DAY_KEYS.length) {
    const d = DAY_KEYS[i]!;
    const k = key(d);
    if (!k) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < DAY_KEYS.length && key(DAY_KEYS[j + 1]!) === k) j++;
    parts.push(`${i === j ? short[d] : `${short[d]}–${short[DAY_KEYS[j]!]}`} ${k}`);
    i = j + 1;
  }
  return parts.length ? parts.join(" · ") : "Sin horario (no atiende)";
}
