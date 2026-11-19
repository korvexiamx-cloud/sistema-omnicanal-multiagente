/**
 * ¿El cliente pide, sin ambigüedad, que no le escribamos más (o que ya no le interesa)?
 *
 * Esto NO es lo mismo que «no gracias» o «lo voy a pensar» (esos solo pausan seguimientos, ver
 * `followup-intent.ts`): aquí la respuesta es una despedida fija, sin modelo, sin precio, sin cita y sin
 * insistir; el trato pasa a «Perdido» si seguía abierto y una persona queda enterada. Por eso la lista es
 * ESTRICTA: ante la duda no se considera baja y sigue el flujo normal.
 *
 * Módulo puro: lo usa el pipeline y las pruebas.
 */

function norm(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PATTERNS: RegExp[] = [
  // «no me escriban», «ya no me molesten», «no me contactes más»
  /\bno me (escriban|escribas|molesten|molestes|contacten|contactes|manden mensajes|mandes mensajes|sigan escribiendo)\b/,
  // «deja de escribirme», «dejen de molestar», «déjenme en paz»
  /\bdej(a|an|en|e) de (escribir|molestar|contactar|mandar)/,
  /\bdej(a|e)(me|nme)? en paz\b/,
  /\bdejenme en paz\b/,
  // «no quiero que me escriban»
  /\bno (quiero|deseo) que me (escriban|contacten|molesten|manden)\b/,
  // «ya no me interesa», «ya no quiero nada / el servicio / la cita»
  /\bya no me interesa\b/,
  /\bya no (quiero|necesito|deseo) (nada|el servicio|la cita|mas informacion|que me)\b/,
];

/**
 * Palabras sueltas de baja: solo si el mensaje ES eso. «alto» («está muy alto») y «basta» («basta con eso») ya NO
 * cuentan: son palabras comunes. «baja» sola se queda: es la palabra clave de baja de siempre en WhatsApp.
 */
const EXACT = /^(stop|baja|unsubscribe|cancelar suscripcion)$/;

/** «No dejen de mandarme…» / «no me dejes de escribir» pide LO CONTRARIO de una baja. */
const NEGATED_STOP = /\b(no|nunca|jamas)\s+(me\s+)?dej(es|en|e|ar|ar[ae]n?)\s+(de\s)/;

/** Si dice por qué medio no (correo, llamada…), no es una baja del chat. */
const ONLY_OTHER_CHANNEL = /\bpor (correo|email|mail|llamada|telefono|sms|whatsapp)\b/;

/** Solo la parte de «no me escriban» (no «ya no me interesa»): con una cita activa «ya no me interesa» es cancelar. */
export function isContactStop(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = norm(text);
  if (!t || t.length > 160 || ONLY_OTHER_CHANNEL.test(t) || NEGATED_STOP.test(t)) return false;
  return EXACT.test(t) || PATTERNS.slice(0, 5).some((re) => re.test(t));
}

/** Preguntar por una política o cómo cancelar NO es pedir que no le escriban («¿cuál es su política si ya no quiero el servicio?»). */
const POLICY_QUESTION =
  /\b(politica|politicas|reembolso|devolucion|garantia|penalizacion|condiciones|que pasa si|que pasaria si|como cancelo|puedo cancelar)\b/;

export function isOptOut(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = norm(text);
  if (!t || t.length > 160) return false; // un párrafo largo no es una baja: se atiende con el flujo normal
  if (EXACT.test(t)) return true;
  if (ONLY_OTHER_CHANNEL.test(t) || NEGATED_STOP.test(t)) return false;
  // «no me escriban», «déjenme en paz»: baja aunque venga con signos de pregunta.
  if (PATTERNS.slice(0, 5).some((re) => re.test(t))) return true;
  // «ya no me interesa / ya no quiero el servicio»: una PREGUNTA (política, cómo cancelar) no es una baja.
  if (/[?¿]/.test(text) || POLICY_QUESTION.test(t)) return false;
  return PATTERNS.slice(5).some((re) => re.test(t));
}

/** Despedida fija: respeta la decisión, sin vender ni prometer nada más. */
export const OPT_OUT_FAREWELL_TEXT =
  "Entendido, no te volveremos a escribir. Gracias por tu tiempo y que tengas un excelente día.";
