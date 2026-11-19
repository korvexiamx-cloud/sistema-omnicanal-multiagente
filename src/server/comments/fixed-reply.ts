/**
 * Respuesta pública a un comentario resuelta por el CÓDIGO, sin modelo, para los casos claros:
 *  - piden precio / informes / disponibilidad → «te escribimos por privado» (en público nunca se dan precios);
 *  - un agradecimiento o elogio corto → un «gracias» cálido.
 * Todo lo demás (preguntas, dudas, bromas, quejas, mensajes largos) devuelve null y lo redacta el modelo.
 * Una queja o un reclamo NUNCA recibe plantilla.
 *
 * Módulo puro (sin BD ni red): lo usa `ai-reply.ts` y las pruebas.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s?¿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Quejas, reclamos y desconfianza: ahí no hay plantilla. */
const NEGATIVE =
  /\b(queja|reclamo|mal|malo|mala|pesimo|pesima|estafa|fraude|robo|enga[nñ]o|nunca|no sirve|no funciona|no responden|no contestan|decepcion\w*|horrible|asco|denuncia\w*|profeco|devolver|reembolso|cancel\w*)\b/;

const PRICE_OR_INFO =
  /\b(precio|precios|cuanto|costo|costos|cuesta|cuestan|informes?|info|informacion|disponibilidad|disponible|disponibles|me interesa|me interesan|interesada|interesado|quiero (comprar|uno|una|mas)|lo quiero|la quiero|cotizacion|cotizar|catalogo|envian|envios?|a cuanto)\b/;

const THANKS =
  /\b(gracias|muchas gracias|excelente|felicidades|hermos[oa]s?|bonit[oa]s?|precios?o?s?[oa]?|genial|increible|me encanta|me encantan|buen trabajo|buenisimo|buenisima|bendiciones|exito|exitos|que lindo|que linda|wow|top|perfecto|amo|amei)\b/;

/** Solo emojis, símbolos o «jaja»: una reacción, no una pregunta. */
const REACTION_ONLY = /^(?:[\p{Extended_Pictographic}\p{Emoji_Presentation}‍️\s]|j[aeiou]+j[aeiou]+j?[aeiou]*|ja+)+$/u;

export const COMMENT_PRIVATE_TEXT = "¡Hola! Te escribimos por privado con la información 😊";
export const COMMENT_THANKS_TEXT = "¡Gracias por tu comentario! 🙌";

const stripEmoji = (s: string) => s.replace(/\s*[\p{Extended_Pictographic}\p{Emoji_Presentation}️]+/gu, "").trim();

export function fixedCommentReply(text: string | null | undefined, opts: { useEmojis?: boolean } = {}): string | null {
  const raw = (text ?? "").trim();
  if (!raw || raw.length > 120) return null;
  if (/https?:\/\/|www\./i.test(raw)) return null;
  const t = norm(raw);
  const emojis = opts.useEmojis !== false;
  const out = (s: string) => (emojis ? s : stripEmoji(s));
  if (NEGATIVE.test(t)) return null;
  if (PRICE_OR_INFO.test(t)) return out(COMMENT_PRIVATE_TEXT);
  // Una pregunta que no es de precio/informes no es un agradecimiento.
  if (t.includes("?") || t.includes("¿")) return null;
  if (t.length <= 70 && (THANKS.test(t) || REACTION_ONLY.test(raw))) return out(COMMENT_THANKS_TEXT);
  return null;
}
