/**
 * Saludo fijo del negocio: si el primer mensaje del cliente es solo un saludo, se le manda el saludo configurado
 * tal cual, sin modelo. Módulo puro: lo usa el pipeline y las pruebas.
 */

import { parseAttachments, type Attachment } from "@/lib/message-attachments";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Un saludo y nada más («hola», «buenas tardes», «qué tal»). */
export function isPureGreeting(text: string | null | undefined): boolean {
  if (!text) return false;
  // «/start» (Telegram, con o sin el código del enlace) es abrir el chat: es un saludo, no una petición.
  if (/^\/start(@\w+)?(\s+\S+)?$/i.test(text.trim())) return true;
  const t = norm(text);
  if (!t || t.length > 32) return false;
  return /^(hola|holi|holis|holaa+|buenas|buenos dias|buenas tardes|buenas noches|buen dia|hey|hello|hi|que tal|saludos|ola)( (buenas|buenos dias|buenas tardes|buenas noches|buen dia|a todos|que tal|como estan|como estas|equipo))?$/.test(t);
}

/** Título que vale como saludo: «Saludo…» o «Saludos…» (el negocio lo escribe a mano, en singular o plural). */
export const GREETING_TITLE = /^\s*saludos?(?![a-z\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1])/i;

/**
 * El mensaje fijo PROPIO cuyo título empieza con «Saludo» (texto y adjuntos sin validar de más: un dato viejo o
 * incompleto en otro mensaje no debe tumbar el saludo), o null.
 */
function greetingCustomMessage(customMessages: unknown): { text: string; attachments: Attachment[] } | null {
  if (!Array.isArray(customMessages)) return null;
  for (const item of customMessages) {
    if (typeof item !== "object" || item === null) continue;
    const { title, text, attachments } = item as { title?: unknown; text?: unknown; attachments?: unknown };
    if (typeof title === "string" && typeof text === "string" && GREETING_TITLE.test(title) && text.trim()) {
      return { text: text.trim(), attachments: parseAttachments(attachments) };
    }
  }
  return null;
}

/** Los adjuntos (imagen, video, PDF, enlace…) del mensaje fijo de saludo; vacío si no tiene o no hay saludo propio. */
export function greetingAttachments(profile: { customMessages?: unknown }): Attachment[] {
  return greetingCustomMessage(profile.customMessages)?.attachments ?? [];
}

/**
 * El saludo del negocio, en este orden:
 *  1. un mensaje fijo PROPIO (Mensajes fijos) cuyo título empieza con «Saludo» (la forma actual: es lo que el negocio ve y
 *     edita, así que manda sobre lo heredado);
 *  2. el campo `greeting` del perfil (heredado: ya no tiene pantalla, pero negocios anteriores lo conservan);
 *  3. el bloque «Saludo para conversaciones nuevas:» del texto del comportamiento (negocios con el prompt anterior).
 * null si no hay.
 */
export function greetingFromProfile(profile: {
  greeting?: string | null;
  rawPrompt?: string | null;
  customMessages?: unknown;
}): string | null {
  const own = greetingCustomMessage(profile.customMessages);
  if (own) return own.text;
  const direct = profile.greeting?.trim();
  if (direct) return direct;
  const m = /(?:^|\n\n)Saludo para conversaciones nuevas:[ \t]*([\s\S]*?)(?=\n\n|$)/.exec(profile.rawPrompt ?? "");
  const found = m?.[1]?.trim();
  return found ? found : null;
}
