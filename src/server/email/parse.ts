import { createHash } from "node:crypto";

/**
 * Piezas PURAS del canal de Correo (sin red ni BD), para poder probarlas solas:
 * limpieza del cuerpo, filtro de correo automático, hilo y llaves de dedup.
 */

/** Máximo de caracteres de un correo que se guarda como mensaje (el resto se corta). */
export const MAX_BODY_CHARS = 8000;

/** Dirección en minúsculas y sin espacios: es la identidad del contacto. */
export function normalizeAddress(address: string): string {
  return address.trim().toLowerCase();
}

export function isValidAddress(address: string): boolean {
  return /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(address.trim());
}

/**
 * Corta la cita del correo anterior: "El lun, 5 oct 2026 escribió:", "On … wrote:",
 * "-----Original Message-----" o el bloque de líneas con ">". Lo que queda es lo que
 * la persona escribió ahora; si no queda nada (solo citó), se conserva el original.
 */
export function stripQuotedReply(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const cut = lines.findIndex(
    (l, i) =>
      /^\s*(on|el)\b.{0,200}\b(wrote|escribi[óo]):\s*$/i.test(l) ||
      /^\s*-{2,}\s*(original message|mensaje original)\s*-{2,}\s*$/i.test(l) ||
      /^\s*(from|de):\s.+/i.test(l) && /^\s*(sent|enviado|date|fecha):/i.test(lines[i + 1] ?? "") ||
      (/^\s*>/.test(l) && i > 0 && lines.slice(i).every((x) => /^\s*(>|$)/.test(x)))
  );
  const kept = (cut === -1 ? lines : lines.slice(0, cut)).join("\n").trim();
  return kept || text.trim();
}

/** Cuerpo listo para guardar: sin cita, sin espacios sobrantes y con tope de largo. */
export function cleanBody(text: string): string {
  const body = stripQuotedReply(text).replace(/\n{3,}/g, "\n\n");
  return body.length > MAX_BODY_CHARS ? `${body.slice(0, MAX_BODY_CHARS)}…` : body;
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™",
  iexcl: "¡", iquest: "¿", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü", euro: "€", bull: "•",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code] ?? m;
  });
}

/**
 * ¿El "texto plano" en realidad trae etiquetas? Algunos remitentes (NameCheap, sistemas
 * viejos) meten el HTML completo en la parte de texto. Se busca estructura, no un «<»
 * suelto: alguien puede escribir "a < b" o "<3" sin que sea HTML.
 */
export function looksLikeHtml(text: string): boolean {
  return /<(html|body|head|div|p|br|table|tr|td|span|a|b|strong|i|em|ul|ol|li|h[1-6]|img|font)(\s[^>]*)?\/?>/i.test(text) ||
    /<\/(html|body|div|p|table|td|span|a|b|strong|li|h[1-6])\s*>/i.test(text);
}

/**
 * HTML → texto legible, sin dependencias: se tiran estilos, scripts y comentarios; los
 * bloques (p, div, tr, li, h1…) y los <br> se vuelven saltos de línea; los enlaces
 * conservan su destino cuando el texto visible no lo dice; las entidades se decodifican.
 */
export function htmlToText(html: string): string {
  let s = html.replace(/\r\n?/g, "\n");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|head|title|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  // El HTML real ignora los saltos del código fuente: se quitan antes de meter los nuestros.
  s = s.replace(/\s*\n\s*/g, " ");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/?(hr)\b[^>]*>/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "\n• ");
  s = s.replace(/<\/(p|div|tr|h[1-6]|table|ul|ol|blockquote|section|article|header|footer|pre)\s*>/gi, "\n");
  s = s.replace(/<(p|div|h[1-6]|table|ul|ol|blockquote|section|article|header|footer|pre)\b[^>]*>/gi, "\n");
  s = s.replace(/<\/t[dh]\s*>/gi, "\t");
  s = s.replace(/<a\b[^>]*href\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, href: string, inner: string) => {
    const label = inner.replace(/<[^>]+>/g, "").trim();
    const url = decodeEntities(href.trim());
    if (!/^https?:\/\//i.test(url) || !label) return label || url;
    return label === url || label.replace(/\/$/, "") === url.replace(/\/$/, "") ? url : `${label} (${url})`;
  });
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  return s
    .split("\n")
    // Espacios repetidos a uno; la tabulación (celda de tabla) se conserva como separador.
    .map((l) => l.replace(/[ \u00a0]+/g, " ").replace(/ ?\t[ \t]*/g, "\t").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * De dónde sale el cuerpo del correo: la parte de texto si es texto de verdad; si viene
 * vacía o trae etiquetas, se convierte el HTML (el de la parte html, o ese mismo texto).
 */
export function bodyFromMail(mail: { text?: string | null; html?: string | false | null }): string {
  const text = (mail.text ?? "").trim();
  const html = typeof mail.html === "string" ? mail.html.trim() : "";
  if (text && !looksLikeHtml(text)) return text;
  if (html) return htmlToText(html);
  return text ? htmlToText(text) : "";
}

/**
 * ¿Es correo automático (boletín, rebote, respuesta automática)? No debe abrir una
 * conversación ni recibir respuesta de la IA: se descarta.
 */
export function isAutomated(input: {
  from: string;
  headers: { get(name: string): unknown };
}): boolean {
  const auto = String(input.headers.get("auto-submitted") ?? "").toLowerCase();
  if (auto && auto !== "no") return true;
  const precedence = String(input.headers.get("precedence") ?? "").toLowerCase();
  if (["bulk", "list", "junk", "auto_reply"].includes(precedence)) return true;
  if (input.headers.get("list-id") || input.headers.get("list-unsubscribe")) return true;
  if (input.headers.get("x-autoreply") || input.headers.get("x-autorespond")) return true;
  return /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i.test(normalizeAddress(input.from));
}

/** Datos del hilo que se guardan en la conversación para poder contestar dentro de él. */
type EmailThreadRef = { subject: string; messageId: string | null; references: string[] };

export function encodeThreadRef(ref: EmailThreadRef): string {
  return JSON.stringify(ref);
}

export function decodeThreadRef(raw: string | null | undefined): EmailThreadRef | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<EmailThreadRef>;
    if (typeof v.subject !== "string") return null;
    return {
      subject: v.subject,
      messageId: typeof v.messageId === "string" ? v.messageId : null,
      references: Array.isArray(v.references) ? v.references.filter((r): r is string => typeof r === "string") : [],
    };
  } catch {
    return null;
  }
}

/** "Re: …" una sola vez, aunque el asunto ya lo traiga ("RE:", "Re :", "RV:"…). */
export function replySubject(subject: string): string {
  const base = subject.trim().replace(/^((re|rv|fwd?)\s*:\s*)+/i, "").trim();
  return base ? `Re: ${base}` : "Re: (sin asunto)";
}

/** Referencias del siguiente correo del hilo: las anteriores + el Message-ID al que se responde. */
export function nextReferences(ref: EmailThreadRef | null): string[] {
  if (!ref) return [];
  return [...ref.references, ...(ref.messageId ? [ref.messageId] : [])].slice(-20);
}

/**
 * Texto con el que el correo entra a la bandeja: el asunto arriba y luego el cuerpo. La
 * bandeja es de chat, así que el asunto va como primera línea en vez de un campo aparte.
 */
export function inboundText(subject: string, body: string): string {
  const s = subject.trim();
  return s ? `Asunto: ${s}\n\n${body}` : body;
}

/**
 * Llave de dedup del mensaje. Se prefiere el Message-ID del correo (estable aunque
 * cambie el UID); sin él se usa un hash del remitente, la fecha y el asunto.
 */
export function dedupKey(input: { messageId: string | null; from: string; date: Date | null; subject: string; uid: number }): string {
  if (input.messageId) return `mail_${createHash("sha1").update(input.messageId).digest("hex").slice(0, 32)}`;
  const raw = `${normalizeAddress(input.from)}|${input.date?.toISOString() ?? input.uid}|${input.subject}`;
  return `mail_${createHash("sha1").update(raw).digest("hex").slice(0, 32)}`;
}

/**
 * ¿El correo es solo cortesía ("gracias", "ok", "recibido", "saludos")? No pide nada, así
 * que el agente no contesta ni escala. Conservador a propósito: con cualquier pregunta o
 * texto largo devuelve false y el mensaje sigue el flujo normal.
 */
export function isCourtesyOnly(text: string): boolean {
  const body = text
    .replace(/^asunto:.*$/im, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!body || body.length > 80 || /[?¿]/.test(body)) return false;
  // Una hora o un número («10:00», «5», «6pm») es una respuesta, no una cortesía: sin letras no es «solo emojis».
  if (/\d/.test(body)) return false;
  const words = body
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return true; // solo emojis o signos
  const COURTESY = new Set([
    "gracias", "muchas", "mil", "ok", "okay", "vale", "listo", "perfecto", "excelente", "genial", "enterado", "recibido",
    "entendido", "de", "acuerdo", "saludos", "atte", "atentamente", "cordialmente", "buen", "buena", "dia", "tarde", "noche",
    "dias", "tardes", "noches", "hasta", "luego", "pronto", "adios", "bye", "thanks", "thank", "you", "gracias", "por", "su", "tu",
    "atencion", "respuesta", "informacion", "ayuda", "tiempo", "quedo", "pendiente", "excelente", "dia", "semana", "fin", "que", "tenga", "tengas",
  ]);
  return words.every((w) => COURTESY.has(w));
}
