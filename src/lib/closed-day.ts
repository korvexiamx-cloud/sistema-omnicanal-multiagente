import { DAY_KEYS, type WeeklyHours } from "@/lib/pro-agenda";
import type { Interval, WeekdayKey } from "@/lib/time/slots";
import type { Urgency } from "@/lib/urgency-intent";

/**
 * Cuando el cliente pide un día sin horarios libres, el agente tiene que explicar POR QUÉ (cerrado, ya lleno…) y ofrecer
 * lo más cercano, no soltar «no tengo horarios». Todo lo que decide el texto vive aquí, puro y probado.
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

/** getUTCDay(): 0 = domingo. */
const KEY_BY_UTC_DAY: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** «domingo 11 de octubre» para un YYYY-MM-DD (un día de calendario no depende de la zona horaria). */
export function dayLabelOf(dayISO: string): { key: WeekdayKey; label: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayISO);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (Number.isNaN(d.getTime())) return null;
  const key = KEY_BY_UTC_DAY[d.getUTCDay()]!;
  return { key, label: `${DAY_NAME[key]} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}` };
}

/**
 * El horario efectivo por día: lo que el negocio abre o, si alguna persona tiene horario propio, la unión (primera
 * hora a última hora). Un día sin tramos en ninguna fuente queda vacío = cerrado.
 */
export function effectiveWeeklyHours(business: WeeklyHours, people: Array<WeeklyHours | null | undefined> = []): WeeklyHours {
  const out: WeeklyHours = {};
  for (const key of DAY_KEYS) {
    const sources: Interval[][] = [];
    const biz = business[key];
    if (biz?.length) sources.push(biz);
    for (const p of people) {
      const own = p?.[key];
      if (own?.length) sources.push(own);
    }
    const all = sources.flat();
    if (all.length === 0) continue;
    const start = all.map((i) => i.start).sort()[0]!;
    const end = all.map((i) => i.end).sort().at(-1)!;
    out[key] = [{ start, end }];
  }
  return out;
}

/**
 * El horario que se le DICE al cliente. Si TODAS las personas activas tienen horario propio, solo ese cuenta (es el que
 * de verdad rige la disponibilidad, ver `agenda/availability.ts`): mezclarlo con el horario por defecto del negocio
 * anunciaría horas en las que nadie atiende. Si alguna persona no tiene horario propio, hereda el del negocio y vale la
 * unión de siempre.
 */
export function publicWeeklyHours(business: WeeklyHours, people: Array<WeeklyHours | null | undefined> = []): WeeklyHours {
  const everyoneHasOwn = people.length > 0 && people.every((p) => p && DAY_KEYS.some((k) => p[k]?.length));
  return effectiveWeeklyHours(everyoneHasOwn ? {} : business, people);
}

/** «lunes a sábado de 10:00 a 18:00 hrs»; agrupa días seguidos con el mismo horario. null si no hay ninguno. */
export function summarizeWeeklyHours(hours: WeeklyHours): string | null {
  const groups: { from: WeekdayKey; to: WeekdayKey; range: string }[] = [];
  for (const key of DAY_KEYS) {
    const iv = hours[key];
    if (!iv?.length) continue;
    const range = iv.map((i) => `${i.start} a ${i.end}`).join(" y ");
    const last = groups[groups.length - 1];
    const prevKey = DAY_KEYS[DAY_KEYS.indexOf(key) - 1];
    if (last && last.range === range && last.to === prevKey) last.to = key;
    else groups.push({ from: key, to: key, range });
  }
  if (groups.length === 0) return null;
  return groups
    .map((g) => `${g.from === g.to ? DAY_NAME[g.from] : `${DAY_NAME[g.from]} a ${DAY_NAME[g.to]}`} de ${g.range} hrs`)
    .join("; ");
}

export type NoSlotsNoteInput = {
  dayISO: string;
  hours: WeeklyHours;
  /** Explicación que el negocio escribió para sus días sin atención (Ajustes → Agenda). */
  closedDaysNote?: string | null;
  urgency?: Urgency | null;
  /** Ya hay horarios cercanos que mostrar justo debajo. */
  hasAlternatives: boolean;
  /** Ese día el negocio cerró (festivo, vacaciones…): `reason` es el nombre del cierre («Navidad»), si lo tiene. */
  closure?: { reason: string | null } | null;
};

/**
 * El texto que va ANTES de la lista de horarios cercanos cuando el día pedido no tiene lugar. Sin saber nada del giro:
 * «ese día» + motivo (cerrado o lleno) + el horario real + la explicación del negocio.
 */
export function noSlotsNote(input: NoSlotsNoteInput): string {
  const info = dayLabelOf(input.dayISO);
  const parts: string[] = [];
  if (input.urgency === "rush") parts.push("Entiendo que es urgente.");

  const open = info ? (input.hours[info.key]?.length ?? 0) > 0 : true;
  const summary = summarizeWeeklyHours(input.hours);
  if (input.closure) {
    // Cerrado por una fecha especial: se dice, con su nombre, y NO se confunde con «ya está lleno».
    const why = input.closure.reason?.trim() ? ` (${input.closure.reason.trim()})` : "";
    parts.push(`${info ? `El ${info.label}` : "Ese día"} no tenemos atención${why}.`);
    if (input.closedDaysNote?.trim()) parts.push(input.closedDaysNote.trim());
  } else if (info && !open) {
    parts.push(`El ${info.label} no tenemos atención${summary ? `: atendemos ${summary}` : ""}.`);
    if (input.closedDaysNote?.trim()) parts.push(input.closedDaysNote.trim());
  } else {
    parts.push(`Para ${info ? `el ${info.label}` : "ese día"} ya no tenemos horarios disponibles.`);
  }

  parts.push(input.hasAlternatives ? "Estos son los horarios más cercanos que tengo:" : "¿Te gustaría que revise otra fecha?");
  return parts.join(" ");
}
