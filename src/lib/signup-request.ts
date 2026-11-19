import { z } from "zod";

/**
 * Solicitud de cuenta (alta con aprobación del súper-admin). Parte PURA y probada: el esquema del formulario, las
 * alertas automáticas de riesgo y los helpers de contraseña/código. Nada aquí toca la base ni la red.
 *
 * Las alertas NO rechazan solas: solo avisan al súper-admin, que decide. Así un falso positivo no deja fuera a un
 * negocio legítimo.
 */

export const SIGNUP_LIMITS = {
  businessName: 120,
  ownerName: 120,
  phone: 30,
  businessKind: 120,
  website: 300,
  description: 1000,
} as const;

/** Segundos mínimos entre abrir el formulario y enviarlo (un bot lo envía al instante). */
export const SIGNUP_MIN_FILL_SECONDS = 4;

const trimmed = (max: number, min = 1) => z.string().trim().min(min).max(max);

export const signupRequestSchema = z.object({
  businessName: trimmed(SIGNUP_LIMITS.businessName, 2),
  ownerName: trimmed(SIGNUP_LIMITS.ownerName, 2),
  email: z.string().trim().toLowerCase().email().max(200),
  phone: z
    .string()
    .trim()
    .max(SIGNUP_LIMITS.phone)
    .regex(/^[+\d][\d\s().-]{6,}$/, "Escribe un teléfono válido"),
  businessKind: trimmed(SIGNUP_LIMITS.businessKind, 3),
  website: z.string().trim().max(SIGNUP_LIMITS.website).optional().default(""),
  description: trimmed(SIGNUP_LIMITS.description, 20),
  acceptTerms: z.literal(true),
  /** Trampa para bots: un humano no ve este campo; si trae algo, se descarta la solicitud. */
  company_website: z.string().max(200).optional().default(""),
  /** Cuándo se abrió el formulario (ms epoch, lo pone el cliente): para detectar envíos instantáneos. */
  openedAt: z.number().int().optional(),
});

export type SignupRequestInput = z.infer<typeof signupRequestSchema>;

export type RiskLevel = "low" | "medium" | "high";

/** Códigos de alerta y su texto para el súper-admin. */
export const RISK_FLAG_TEXT: Record<string, string> = {
  prohibited_topic: "Menciona un tema que las políticas de Meta prohíben o restringen (rifas, apuestas, adultos, armas, etc.)",
  disposable_email: "Correo desechable o temporal",
  url_shortener: "El enlace es un acortador (oculta el destino real)",
  invalid_url: "El enlace no es una dirección web válida",
  no_website: "No dio ninguna página ni red social para verificar el negocio",
  duplicate_email: "Ya existe otra solicitud con este correo",
  email_unverified: "El correo no se pudo verificar",
};

const HIGH_FLAGS = new Set(["prohibited_topic", "disposable_email"]);
const MEDIUM_FLAGS = new Set(["url_shortener", "invalid_url", "duplicate_email", "email_unverified"]);

/** Temas que Meta prohíbe o restringe para cuentas comerciales de WhatsApp, Instagram y Messenger. */
const PROHIBITED_PATTERNS: RegExp[] = [
  /\brifas?\b/i,
  /\bsorteos?\b/i,
  /\bapuestas?\b/i,
  /\bcasino/i,
  /\bpoker\b/i,
  /\bloter[ií]as?\b/i,
  /\bpron\b|\bporno/i,
  /\bescorts?\b/i,
  /\bacompa[ñn]antes? (sexual|er[oó]tic)/i,
  /\bcontenido (para )?adultos\b|\badult content\b/i,
  /\barmas? de fuego\b|\bmunici[oó]n(es)?\b/i,
  /\bdrogas?\b|\bmarihuana\b|\bcannabis\b/i,
  /\bpir[aá]mide(s)?\b|\bmulti ?nivel\b|\besquema ponzi\b/i,
  /\bcr[eé]ditos? (r[aá]pidos?|sin bur[oó])/i,
  /\bcriptomonedas?\b|\bcripto\b|\bbitcoin\b|\bforex\b/i,
  /\bmedicamentos? (controlados?|sin receta)\b/i,
  /\bdocumentos? falsos?\b|\bcopias? de marcas?\b/i,
];

const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "temp-mail.org", "tempmail.com", "yopmail.com",
  "trashmail.com", "sharklasers.com", "getnada.com", "throwawaymail.com", "dispostable.com", "maildrop.cc",
  "fakeinbox.com", "mintemail.com", "mohmal.com", "emailondeck.com", "tempail.com", "burnermail.io",
]);

const URL_SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rb.gy", "shorturl.at",
  "linktr.ee", "tiny.cc", "rebrand.ly",
]);

/** Normaliza lo que escribió la persona a una URL absoluta, o null si no es una dirección web válida. */
export function normalizeWebsite(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const candidate = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Alertas automáticas de una solicitud. `duplicateEmail` y `emailVerified` los decide el servicio (necesita la base y
 * el resultado de la verificación); el resto sale solo del contenido.
 */
export function assessSignupRisk(input: {
  email: string;
  businessName: string;
  businessKind: string;
  website: string;
  description: string;
  duplicateEmail?: boolean;
  emailVerified?: boolean;
}): { flags: string[]; level: RiskLevel } {
  const flags: string[] = [];
  const text = `${input.businessName}\n${input.businessKind}\n${input.description}`;
  if (PROHIBITED_PATTERNS.some((re) => re.test(text))) flags.push("prohibited_topic");

  const domain = input.email.split("@")[1]?.toLowerCase() ?? "";
  if (DISPOSABLE_DOMAINS.has(domain)) flags.push("disposable_email");

  const raw = input.website.trim();
  if (!raw) {
    flags.push("no_website");
  } else {
    const url = normalizeWebsite(raw);
    if (!url) flags.push("invalid_url");
    else if (URL_SHORTENERS.has(new URL(url).hostname.replace(/^www\./, "").toLowerCase())) flags.push("url_shortener");
  }

  if (input.duplicateEmail) flags.push("duplicate_email");
  if (input.emailVerified === false) flags.push("email_unverified");

  const level: RiskLevel = flags.some((f) => HIGH_FLAGS.has(f))
    ? "high"
    : flags.some((f) => MEDIUM_FLAGS.has(f)) || flags.length >= 2
      ? "medium"
      : "low";
  return { flags, level };
}

/** Contraseña de la cuenta nueva: mínimo 8 (igual que el resto del CRM) y que no sea trivial. */
export function validateNewPassword(password: string, email?: string): string | null {
  if (password.length < 8) return "La contraseña debe tener al menos 8 caracteres";
  if (password.length > 128) return "La contraseña es demasiado larga";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Usa letras y números en la contraseña";
  if (email && password.toLowerCase().includes(email.split("@")[0]!.toLowerCase()) && email.split("@")[0]!.length >= 4) {
    return "La contraseña no debe contener tu correo";
  }
  return null;
}

/** Estados en los que una solicitud todavía puede aprobarse o rechazarse. */
export function isReviewable(status: string): boolean {
  return status === "pending";
}
