import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";

/**
 * El enlace «Agregar a mi calendario» de una cita: `…/api/public/calendar/<id>.<firma>.ics`.
 *
 * Sin sesión a propósito (lo abre el cliente desde WhatsApp), así que la firma HMAC atada al id de la cita es lo que
 * impide pedir la cita de otro: sin firma válida, 404. No caduca: el mismo enlace sirve para actualizar el evento si
 * la cita cambia. La firma usa `ENCRYPTION_KEY` solo como secreto HMAC (igual que `meta/public-media-token`).
 */

const SIG_LENGTH = 32;
const ID_RE = /^[\w-]{1,64}$/;

function secret(): Buffer {
  return Buffer.from(getEnv().ENCRYPTION_KEY, "base64");
}

function macOf(bookingId: string): string {
  return createHmac("sha256", secret()).update(`calendar:${bookingId}`).digest("hex").slice(0, SIG_LENGTH);
}

export function signCalendarToken(bookingId: string): string {
  return `${bookingId}.${macOf(bookingId)}`;
}

/** El id de la cita si el token (con o sin `.ics` final) es válido; null si está corrupto o la firma no cuadra. */
export function verifyCalendarToken(rawToken: string): string | null {
  const token = rawToken.replace(/\.ics$/i, "");
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!ID_RE.test(id) || sig.length !== SIG_LENGTH) return null;
  const a = Buffer.from(macOf(id), "utf8");
  const b = Buffer.from(sig, "utf8");
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

/** URL pública completa del enlace de calendario de una cita. */
export function calendarUrlFor(bookingId: string): string {
  const base = getEnv().APP_BASE_URL.replace(/\/$/, "");
  return `${base}/api/public/calendar/${signCalendarToken(bookingId)}.ics`;
}
