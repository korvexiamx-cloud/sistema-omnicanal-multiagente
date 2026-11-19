/**
 * Chat web — parte PURA (sin servidor ni BD): validaciones, orígenes permitidos y el código que
 * el negocio pega en su página. La usan las rutas públicas, la pantalla de Canales y las pruebas.
 */

/** Prefijo de la identidad del visitante en `contact.wa_identity`. */
export const WEBCHAT_PREFIX = "wc:";

export const WEBCHAT_MAX_TEXT = 2000;
export const WEBCHAT_MAX_NAME = 60;
export const WEBCHAT_MAX_ORIGINS = 20;

/** Llave secreta del visitante: la genera su navegador (32 hex = 128 bits). */
export function isValidVisitorId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

/** Llave pública del sitio (la que va en el código pegado). */
export function isValidSiteKey(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{24,64}$/.test(value);
}

export function isValidColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** Texto del visitante: sin caracteres de control, recortado; null si queda vacío. */
export function cleanVisitorText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (!text) return null;
  return text.slice(0, WEBCHAT_MAX_TEXT);
}

export function cleanVisitorName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  return name ? name.slice(0, WEBCHAT_MAX_NAME) : null;
}

/** «https://Mi-Sitio.com/ruta?x=1» → «https://mi-sitio.com»; null si no es http(s). */
export function normalizeOrigin(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname) return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

/** Texto del campo «Páginas permitidas» → lista limpia, sin repetidos. */
export function parseOrigins(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const origin = normalizeOrigin(part);
    if (origin && !out.includes(origin)) out.push(origin);
    if (out.length >= WEBCHAT_MAX_ORIGINS) break;
  }
  return out;
}

/**
 * ¿Esta página puede mostrar el widget? Lista vacía = cualquiera. «www.» y el dominio pelón
 * cuentan como el mismo sitio (los negocios suelen escribir uno y usar el otro).
 */
export function originAllowed(allowed: string[], origin: string | null | undefined): boolean {
  if (allowed.length === 0) return true;
  if (!origin) return false;
  const norm = normalizeOrigin(origin);
  if (!norm) return false;
  const bare = (o: string) => o.replace("://www.", "://");
  return allowed.some((a) => bare(a) === bare(norm));
}

export type WebchatPublicConfig = {
  title: string;
  welcome: string;
  color: string;
  position: "right" | "left";
  askName: boolean;
  /** URL del logo del negocio (el del menú de Marca), o null si no subió uno. */
  logo: string | null;
};

export type WebchatMediaDto = {
  kind: "image" | "video" | "audio" | "document";
  /** Ruta relativa al sitio: `/api/public/webchat/<llave>/media/<id>`; el widget le antepone el origen del CRM y `?v=`. */
  path: string;
  name: string | null;
};

export type WebchatMessageDto = {
  id: string;
  /** `visitor` = lo escribió quien visita; `team` = el negocio (persona o agente de IA). */
  from: "visitor" | "team";
  /** Texto, o el pie de foto cuando trae archivo. */
  text: string;
  media?: WebchatMediaDto;
  at: string;
};

/** El código que el negocio pega justo antes de `</body>`. */
export function embedSnippet(baseUrl: string, siteKey: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `<script src="${base}/webchat.js" data-key="${siteKey}" async></script>`;
}
