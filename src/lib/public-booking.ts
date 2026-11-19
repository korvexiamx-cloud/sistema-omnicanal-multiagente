import { randomBytes } from "node:crypto";
import { z } from "zod";

/**
 * Reserva pública en línea — piezas PURAS (sin BD): el secreto del enlace, la validación de lo que escribe el cliente
 * y los topes de tasa. El enlace es `/reservar/<llave>`; la llave es el único secreto (no hay sesión).
 */

/** 24 bytes aleatorios en base64url = 32 caracteres, no adivinables. */
export function generateLinkKey(): string {
  return randomBytes(24).toString("base64url");
}

const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** ¿Tiene forma de llave? Filtra basura antes de tocar la BD. */
export function isLinkKey(raw: unknown): raw is string {
  return typeof raw === "string" && KEY_RE.test(raw);
}

/** Quita espacios dobles y caracteres de control; un nombre o una nota nunca llevan saltos raros. */
export function cleanText(raw: string, max: number): string {
  return raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export const NAME_MAX = 80;
export const NOTES_MAX = 300;

/** Lo que manda el formulario público al reservar. */
export const publicBookSchema = z.object({
  name: z.string().min(1).max(200),
  /** Teléfono con código de país (las confirmaciones y recordatorios salen por WhatsApp). */
  phone: z.string().min(1).max(40),
  startUtc: z.string().datetime({ offset: true }),
  serviceId: z.string().min(1).max(64).nullish(),
  professionalId: z.string().min(1).max(64).nullish(),
  notes: z.string().max(1000).nullish(),
  /** Señuelo anti-bots: un humano nunca lo ve ni lo llena. */
  website: z.string().max(200).nullish(),
});
export type PublicBookInput = z.infer<typeof publicBookSchema>;

/** Dígitos del teléfono si tiene un largo posible (7–15, con código de país); null si no. */
export function phoneDigits(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  return /^\d{7,15}$/.test(digits) ? digits : null;
}

/** Topes de tasa de la reserva pública (ventana en ms, máximo de intentos). */
export const PUBLIC_BOOKING_LIMITS = {
  /** Consultas de horarios por IP. */
  readIp: { windowMs: 60_000, max: 60 },
  /** Reservas por IP. */
  bookIp: { windowMs: 10 * 60_000, max: 6 },
  /** Reservas por teléfono: nadie agenda más de 3 veces al día desde el mismo número. */
  bookPhone: { windowMs: 24 * 60 * 60_000, max: 3 },
  /** Reservas por negocio: aunque rote IP y teléfono, un enlace no puede inundar la agenda. */
  bookOrg: { windowMs: 60 * 60_000, max: 60 },
} as const;
