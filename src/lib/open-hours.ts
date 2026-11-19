import { DAY_KEYS, type WeeklyHours } from "@/lib/pro-agenda";
import type { WeekdayKey } from "@/lib/time/slots";

/**
 * ¿El negocio está abierto AHORA? y, si no, ¿cuándo abre? (módulo puro).
 *
 * Sirve para que, cuando una conversación pasa a una persona fuera de horario, el cliente sepa cuándo lo atenderán
 * (en vez de quedarse esperando sin saber). Con el horario efectivo de la agenda, en la zona del negocio.
 */

const DAY_NAME: Record<WeekdayKey, string> = {
  mon: "lunes",
  tue: "martes",
  wed: "miércoles",
  thu: "jueves",
  fri: "viernes",
  sat: "sábado",
  sun: "domingo",
};

const WEEKDAY_KEY: Record<string, WeekdayKey> = { Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat", Sun: "sun" };

export type OpenStatus =
  | { open: true }
  | { open: false; next: { when: "today" | "tomorrow" | "later"; dayName: string; time: string } | null };

/** Día de la semana y minutos desde medianoche, en la zona del negocio. */
function localParts(now: Date, timezone: string): { key: WeekdayKey; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const key = WEEKDAY_KEY[get("weekday")] ?? "mon";
  return { key, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

const toMinutes = (hhmm: string): number => {
  const [h = "0", m = "0"] = hhmm.split(":");
  return Number(h) * 60 + Number(m);
};

export function openStatus(hours: WeeklyHours, timezone: string, now: Date): OpenStatus {
  const { key, minutes } = localParts(now, timezone);
  const todayIdx = DAY_KEYS.indexOf(key);

  const todayIntervals = hours[key] ?? [];
  if (todayIntervals.some((i) => minutes >= toMinutes(i.start) && minutes < toMinutes(i.end))) return { open: true };

  // Hoy más tarde.
  const later = todayIntervals
    .map((i) => toMinutes(i.start))
    .filter((s) => s > minutes)
    .sort((a, b) => a - b)[0];
  if (later !== undefined) {
    const hh = String(Math.floor(later / 60)).padStart(2, "0");
    const mm = String(later % 60).padStart(2, "0");
    return { open: false, next: { when: "today", dayName: DAY_NAME[key], time: `${hh}:${mm}` } };
  }

  // Los próximos 7 días.
  for (let step = 1; step <= 7; step++) {
    const nextKey = DAY_KEYS[(todayIdx + step) % 7]!;
    const iv = hours[nextKey] ?? [];
    if (iv.length === 0) continue;
    const start = iv.map((i) => i.start).sort()[0]!;
    return {
      open: false,
      next: { when: step === 1 ? "tomorrow" : "later", dayName: DAY_NAME[nextKey], time: start },
    };
  }
  return { open: false, next: null };
}

/** El aviso para el cliente cuando se le pasa a una persona fuera de horario. null = abierto o sin horario conocido. */
export function closedHoursNotice(status: OpenStatus): string | null {
  if (status.open) return null;
  const n = status.next;
  if (!n) return "Por ahora estamos fuera de horario; apenas abramos una persona del equipo te atiende por aquí. 🙏";
  const cuando =
    n.when === "today" ? `hoy a las ${n.time}` : n.when === "tomorrow" ? `mañana ${n.dayName} a las ${n.time}` : `el ${n.dayName} a las ${n.time}`;
  return `Por ahora estamos fuera de horario. Una persona del equipo te atiende por aquí ${cuando}. 🙏`;
}
