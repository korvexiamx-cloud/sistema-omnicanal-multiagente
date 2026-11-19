/**
 * Preguntas que se contestan con lo YA CONFIGURADO, sin modelo (módulo puro):
 *  - cortesías («gracias», «ok», 👍): no piden respuesta, y contestarlas gasta un mensaje del plan y un llamado al modelo;
 *  - horario de atención («¿a qué hora abren?», «¿abren los sábados?»): sale del horario de la agenda;
 *  - formas de pago («¿aceptan tarjeta?», «¿puedo pagar en transferencia?»): sale de la respuesta que el negocio ya
 *    escribió en su Conocimiento (P / R), literal.
 *
 * Muy conservador: solo mensajes cortos y de UN tema. Ante la duda devuelve false/null y decide el modelo.
 */

import { isCourtesyOnly } from "@/server/email/parse";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Un agradecimiento o reconocimiento suelto que no pide nada. Quien lo llama debe confirmar además que NO había una
 * pregunta pendiente del agente (un «ok» a «¿te agendo?» sí es una respuesta).
 */
export function isAcknowledgmentOnly(text: string | null | undefined): boolean {
  const t = (text ?? "").trim();
  if (!t || t.length > 60) return false;
  return isCourtesyOnly(t);
}

/** El cliente quiere HACER algo o mezcla otro tema: eso lo decide el turno normal. */
const MIXED =
  /\b(agend\w*|cita|citas|reserv\w*|apart\w*|cancel\w*|reprogram\w*|mover|cambiar|precio|costo|cuesta|cuanto|urgente|urgencia|dolor|queja|reclamo|factura|disponib\w*|libres?|huecos?|visit\w*|conocer\w*|recorrid\w*|ver (la|el|esa|esta) (casa|depa\w*|propiedad))\b/;

// ───── Horario de atención ─────

const HOURS =
  /\b(a que hora (abren|cierran|atienden|salen|empiezan|inician|abre|cierra)|hasta que hora|desde que hora|que horario(s)?|cual es (su|el) horario|horario(s)? de (atencion|servicio|apertura)|(que )?dias (abren|atienden|trabajan|laboran|dan servicio)|abren (los )?(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|fines de semana)|atienden (los )?(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|fines de semana)|estan abiertos|siguen abiertos|abren hoy|abren manana|atienden hoy|atienden manana)\b/;

export function detectHoursQuestion(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = norm(text);
  if (!t || t.length > 80 || MIXED.test(t)) return false;
  return HOURS.test(t);
}

/** La respuesta de horario a partir del resumen del horario («lunes a sábado de 10:00 a 18:00 hrs»). */
export function renderHoursAnswer(summary: string | null | undefined): string | null {
  const s = summary?.trim();
  if (!s) return null;
  return `Nuestro horario de atención es: ${s}. 🕒`;
}

// ───── Formas de pago ─────

const PAYMENT =
  /\b(aceptan|acepta|reciben|recibe|puedo pagar|se puede pagar|como (puedo )?pago|como se paga|formas? de pago|metodos? de pago|medios de pago|pagan con|pago con|pagar con|pagar en|a meses|meses sin intereses|financiamiento|a credito|transferencia|tarjeta|efectivo|deposito|contado)\b/;

export function detectPaymentQuestion(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = norm(text);
  if (!t || t.length > 90 || MIXED.test(t.replace(/\b(precio|costo|cuesta|cuanto)\b/g, ""))) return false;
  return PAYMENT.test(t);
}

type FaqLike = { id: string; question: string | null; answer: string | null };

/**
 * La respuesta de pago que el negocio ya escribió: entre sus P / R, la ÚNICA cuyo texto habla de pagos. Con ninguna o
 * con varias (podrían contradecirse o ser de otro tema) devuelve null y decide el modelo con todo el conocimiento.
 */
export function pickPaymentFaq<T extends FaqLike>(entries: T[]): T | null {
  const hits = entries.filter((e) => e.answer?.trim() && PAYMENT.test(norm(e.question ?? "")));
  return hits.length === 1 ? hits[0]! : null;
}
