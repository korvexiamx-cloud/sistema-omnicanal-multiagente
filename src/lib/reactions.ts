/** Reacciones a mensajes (Messenger/Instagram) y «me gusta» a comentarios — parte PURA, compartida por servidor y pantalla. */

export type ReactionMessageMode = "off" | "gracias" | "todo";
export type ReactionCommentMode = "off" | "positivos" | "todos";

/** Las que se ofrecen en el CRM para Messenger (Meta acepta cualquier emoji en el Send API). */
export const MESSENGER_REACTIONS = ["❤️", "👍", "😂", "😮", "😢", "🙏"] as const;
/** Instagram: la API documenta solo el corazón («love»). */
export const INSTAGRAM_REACTIONS = ["❤️"] as const;

export const HEART = "❤️";
export const THUMBS_UP = "👍";

/** Canales donde el negocio puede reaccionar a un mensaje. */
export function canReactOnChannel(channel: string): boolean {
  return channel === "messenger" || channel === "instagram";
}

export function reactionsFor(channel: string): readonly string[] {
  return channel === "instagram" ? INSTAGRAM_REACTIONS : channel === "messenger" ? MESSENGER_REACTIONS : [];
}

/** Quita acentos y pasa a minúsculas para comparar texto sin depender de cómo lo escribió el cliente. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

const THANKS = /\b(gracias|muchas gracias|mil gracias|grax|thank|thanks|te lo agradezco|se lo agradezco|excelente|perfecto|genial|super|buenisimo|de acuerdo|enterado|listo|vale|ok|okay|va|sale|entendido|quedamos|hasta luego|buen dia|buenas noches|bye|adios)\b/;
const THUMBS = /^(?:👍|👌|🙌|✅|💪)+$/u;
const HEARTS = /^(?:❤️|❤|💕|😍|🥰|😘|🙏|💖|💙|💚)+$/u;
const COMPLAINT = /\b(queja|molest|enojad|pesimo|fraude|estafa|malisimo|horrible|nunca|no funciona|reclamo|devolucion|cancelar|demanda|profeco)\b/;

/**
 * Reacción automática a un mensaje ENTRANTE, sin modelo: el negocio elige cuánto reaccionar.
 * - `gracias`: solo agradecimientos, confirmaciones y despedidas (corazón o pulgar).
 * - `todo`: a todo mensaje de texto, pulgar por defecto.
 * Una queja nunca recibe reacción alegre.
 */
export function pickMessageReaction(text: string | null, mode: ReactionMessageMode): string | null {
  if (mode === "off") return null;
  const raw = (text ?? "").trim();
  if (!raw) return mode === "todo" ? THUMBS_UP : null;
  if (COMPLAINT.test(plain(raw))) return null;
  if (HEARTS.test(raw)) return HEART;
  if (THUMBS.test(raw)) return THUMBS_UP;
  const p = plain(raw);
  // Un agradecimiento es corto; una frase larga con «gracias» al final suele traer una pregunta.
  if (p.length <= 60 && !p.includes("?") && THANKS.test(p)) return /gracias|thank|grax|agradezco/.test(p) ? HEART : THUMBS_UP;
  return mode === "todo" ? THUMBS_UP : null;
}

const POSITIVE = /\b(gracias|excelente|me encanta|encanto|hermoso|hermosa|bonito|bonita|genial|increible|felicidades|felicitaciones|buenisimo|buenisima|recomendado|recomiendo|lo mejor|chulo|padrisimo|wow|amo|perfecto|bendiciones|exito|exitos|super)\b/;
const EMOJI_ONLY_POSITIVE = /^(?:[\s❤️❤💕😍🥰😘🙏💖👍👏🙌🔥✨💯😊😁🤩💙💚]+)$/u;

/** ¿Un comentario merece «me gusta» automático? Ni con dudas ni quejas: solo elogios y agradecimientos claros. */
export function isPositiveComment(text: string): boolean {
  const raw = text.trim();
  if (!raw) return false;
  if (EMOJI_ONLY_POSITIVE.test(raw)) return true;
  const p = plain(raw);
  if (p.includes("?") || COMPLAINT.test(p)) return false;
  return POSITIVE.test(p);
}

export function shouldLikeComment(text: string, mode: ReactionCommentMode): boolean {
  if (mode === "off") return false;
  if (mode === "todos") return !COMPLAINT.test(plain(text));
  return isPositiveComment(text);
}

export const REACTION_MESSAGE_MODE_LABEL: Record<ReactionMessageMode, string> = {
  off: "Apagadas",
  gracias: "Solo agradecimientos y confirmaciones",
  todo: "A todos los mensajes",
};

export const REACTION_COMMENT_MODE_LABEL: Record<ReactionCommentMode, string> = {
  off: "Apagado",
  positivos: "Solo comentarios positivos",
  todos: "A todos los comentarios",
};

const REACTION_EMOJI: Record<string, string> = {
  love: "❤️",
  like: "👍",
  smile: "😆",
  laugh: "😆",
  wow: "😮",
  sad: "😢",
  angry: "😡",
  dislike: "👎",
};

/** Emoji de la reacción que manda el webhook de Meta (`react`/`unreact`); null = el cliente la quitó. */
export function reactionEmoji(r: { action?: string; emoji?: string; reaction?: string }): string | null {
  if (r.action === "unreact") return null;
  return r.emoji || REACTION_EMOJI[r.reaction ?? ""] || "👍";
}
