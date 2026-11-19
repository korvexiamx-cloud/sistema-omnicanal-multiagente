/**
 * Archivo de calendario (.ics, RFC 5545) de UNA cita, para que el cliente la agregue a su Google Calendar, Apple
 * Calendar u Outlook con un toque. Módulo puro: sin BD ni red.
 *
 * Las actualizaciones llegan por el mismo enlace: el `UID` es fijo (el id de la cita) y el `SEQUENCE` sube con cada
 * cambio, así que al volver a abrir el archivo el calendario del cliente ACTUALIZA el evento en vez de duplicarlo; una
 * cita cancelada sale con `STATUS:CANCELLED` (y `METHOD:CANCEL`) y el calendario la quita.
 */

/** Las alarmas que lleva el evento del calendario del cliente cuando el negocio no eligió otras: 1 día y 30 min antes. */
export const DEFAULT_CALENDAR_ALARMS = [24 * 60, 30];
export const MAX_CALENDAR_ALARMS = 3;
/** Tope de una alarma: 4 semanas antes. */
const MAX_ALARM_MINUTES = 28 * 24 * 60;

/**
 * Deja las alarmas en una lista sana: enteros de 1 minuto a 4 semanas, sin repetir, de la más lejana a la más cercana
 * y máximo 3. Lo que no es una lista (nunca configurado) vale el valor por defecto; una lista vacía es válida (sin alarmas).
 */
export function normalizeCalendarAlarms(value: unknown): number[] {
  if (!Array.isArray(value)) return [...DEFAULT_CALENDAR_ALARMS];
  const ok = new Set<number>();
  for (const v of value) {
    const n = Math.round(Number(v));
    if (Number.isFinite(n) && n >= 1 && n <= MAX_ALARM_MINUTES) ok.add(n);
  }
  return [...ok].sort((a, b) => b - a).slice(0, MAX_CALENDAR_ALARMS);
}

export type BookingIcsInput = {
  /** Id de la cita: es el UID del evento (no cambia nunca). */
  bookingId: string;
  /** Dominio del CRM, para el UID (`id@dominio`). */
  uidDomain: string;
  startUtc: Date;
  durationMinutes: number;
  /** Título del evento (servicio — negocio). */
  summary: string;
  description?: string | null;
  /** Dónde: el enlace de la reunión o el lugar. */
  location?: string | null;
  /** Enlace de la reunión (se pone también en `URL`). */
  url?: string | null;
  cancelled: boolean;
  /** Última modificación de la cita: de aquí sale el `SEQUENCE`. */
  updatedAt: Date;
  /** Cuándo se genera el archivo (DTSTAMP); por defecto, ahora. */
  now?: Date;
  /** Minutos antes de la cita en que suena la alarma del calendario del cliente. */
  alarmsMinutesBefore?: number[];
};

/** Escapa un valor de texto (RFC 5545 §3.3.11). */
export function escapeIcsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
}

/** Dobla una línea a 75 octetos (continuación con un espacio), sin partir un carácter de varios bytes. */
export function foldIcsLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  // La primera línea admite 75 octetos; las de continuación, 74 (el espacio inicial cuenta).
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74;
    }
    cur += ch;
    curBytes += b;
  }
  if (cur) out.push(cur);
  return out.join("\r\n ");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Fecha-hora UTC en formato iCalendar: 20261021T153000Z. */
export function icsUtc(d: Date): string {
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** Versión del evento: sube con cada modificación de la cita (minutos desde 2020, siempre creciente). */
export function icsSequence(updatedAt: Date): number {
  const since2020 = Date.UTC(2020, 0, 1);
  return Math.max(0, Math.floor((updatedAt.getTime() - since2020) / 60_000));
}

export function buildBookingIcs(input: BookingIcsInput): string {
  const start = input.startUtc;
  const end = new Date(start.getTime() + Math.max(1, input.durationMinutes) * 60_000);
  const alarms = input.alarmsMinutesBefore ?? DEFAULT_CALENDAR_ALARMS;
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OpenCRM//Citas//ES",
    "CALSCALE:GREGORIAN",
    `METHOD:${input.cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:${input.bookingId}@${input.uidDomain}`,
    `DTSTAMP:${icsUtc(input.now ?? new Date())}`,
    `DTSTART:${icsUtc(start)}`,
    `DTEND:${icsUtc(end)}`,
    `SEQUENCE:${icsSequence(input.updatedAt)}`,
    `SUMMARY:${escapeIcsText(input.cancelled ? `Cancelada: ${input.summary}` : input.summary)}`,
  ];
  if (input.description?.trim()) lines.push(`DESCRIPTION:${escapeIcsText(input.description.trim())}`);
  if (input.location?.trim()) lines.push(`LOCATION:${escapeIcsText(input.location.trim())}`);
  if (input.url?.trim()) lines.push(`URL:${input.url.trim()}`);
  lines.push(`STATUS:${input.cancelled ? "CANCELLED" : "CONFIRMED"}`, "TRANSP:OPAQUE");
  if (!input.cancelled) {
    for (const m of alarms) {
      if (!Number.isFinite(m) || m <= 0) continue;
      lines.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcsText(input.summary)}`,
        `TRIGGER:-PT${Math.round(m)}M`,
        "END:VALARM"
      );
    }
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
