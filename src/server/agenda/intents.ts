import { timeTargets, wantsToCancel } from "@/server/agenda/choose-slot";
import { defOf, renderMessage } from "@/lib/fixed-messages";

/**
 * Cancelar y reagendar una cita: un flujo del CÓDIGO, sin modelo.
 *
 * Cuando el cliente ya tiene una cita activa y escribe que quiere cancelarla o moverla, el sistema:
 *  - cancelar → pide UNA confirmación con los datos reales de la cita (y ofrece moverla) y cancela solo con un «sí»;
 *  - reagendar → muestra los horarios disponibles de su misma persona/servicio y mueve la cita al que elija.
 * No se guarda estado en la base: la etapa del flujo se lee de lo ÚLTIMO que el sistema le escribió al cliente
 * (esos textos empiezan siempre con los prefijos de aquí abajo).
 *
 * Módulo puro (sin BD, sin red): lo usa el pipeline y las pruebas.
 */

/** Todo mensaje de confirmación de cancelación empieza así: es la «marca» de que se espera un sí o un no. */
export const CANCEL_CONFIRM_PREFIX = "Entiendo. ¿Confirmas que quieres cancelar tu cita";
/** Todo mensaje con horarios para MOVER una cita empieza así: la respuesta del cliente es sobre esos horarios. */
/** Inicio del aviso «no tienes una cita vigente» (reagendar sin cita): el flujo lo reconoce para no repetirlo. */
export const NO_ACTIVE_BOOKING_PREFIX = "Ahorita no tengo una cita vigente a tu nombre";

export const RESCHEDULE_INTRO = "Claro, estos son los horarios disponibles para mover tu cita:";

type FlowState = "cancel_confirm" | "reschedule_choice" | null;

/** Lo que el negocio configuró (o los de siempre): el flujo reconoce su paso por cómo EMPIEZA lo último que escribió. */
type KnownFlowTexts = { cancelConfirmTemplate?: string; rescheduleIntro?: string };

const literalStart = (template: string) => template.split("{")[0]!.trim();

export function flowStateFromLastOutbound(lastOutboundText: string | null | undefined, known: KnownFlowTexts = {}): FlowState {
  const t = (lastOutboundText ?? "").trimStart();
  const confirmStarts = [CANCEL_CONFIRM_PREFIX, known.cancelConfirmTemplate ? literalStart(known.cancelConfirmTemplate) : ""];
  if (confirmStarts.some((s) => s && t.startsWith(s))) return "cancel_confirm";
  const introStarts = [RESCHEDULE_INTRO, known.rescheduleIntro ? literalStart(known.rescheduleIntro) : ""];
  if (introStarts.some((s) => s && t.startsWith(s))) return "reschedule_choice";
  return null;
}

/** La cita escrita como parte de una frase: «de Limpieza del jue 8 oct, 16:00 con Ana». */
export function describeBookingForMessage(b: { serviceName: string | null; label: string; professionalName: string | null }): string {
  const que = b.serviceName ? `de ${b.serviceName} ` : "";
  const con = b.professionalName ? ` con ${b.professionalName}` : "";
  return `${que}del ${b.label}${con}`;
}

export function cancelConfirmText(
  b: { serviceName: string | null; label: string; professionalName: string | null },
  template?: string
): string {
  return renderMessage(template?.trim() || defOf("cancel_confirm").default, { cita: describeBookingForMessage(b) });
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** ¿Quiere mover su cita a otro horario? */
export function wantsReschedule(text: string): boolean {
  const t = norm(text);
  return (
    /\breagend/.test(t) ||
    /\breprogram/.test(t) ||
    /\b(cambiar|mover|cambio|muevo|pasar|recorrer)\w* .{0,25}\b(cita|hora|horario|fecha|dia)\b/.test(t) ||
    /\botro (horario|dia|hora|fecha)\b/.test(t) ||
    /\b(muevela|cambiala|pasala|recorrela)\b/.test(t)
  );
}

/**
 * «Mejor cámbiala a las 5 pm»: pide mover la cita Y ya dice a qué hora. Con una negación («no puedo a las 5, cámbiala»)
 * la hora es la que NO sirve, y una pregunta («¿puedo cambiarla a las 5?») no ordena nada: ninguna de las dos cuenta.
 */
export function movesToExplicitTime(text: string): boolean {
  if (!wantsReschedule(text) || /[?¿]/.test(text)) return false;
  if (/\b(no|ni|sin|tampoco|nunca)\b/.test(norm(text))) return false;
  return timeTargets(text) !== null;
}

/** Un «sí» claro (al inicio del mensaje). */
export function isAffirmative(text: string): boolean {
  return /^(si|sii+|sip|claro|confirmo|confirmado|ok|okay|dale|adelante|va|de acuerdo|correcto|asi es|por favor|cancelala|cancela|cancelar)\b/.test(norm(text));
}

/** Un «no» claro (al inicio del mensaje). */
export function isNegative(text: string): boolean {
  return /^(no|nop|nel|mejor no|dejala|dejalo|ya no|no la canceles|no cancel\w*|olvidalo|olvida)\b/.test(norm(text));
}

type AgendaStep =
  /** No es de este flujo: sigue el turno normal (modelo). */
  | { kind: "none" }
  | { kind: "ask_cancel_confirm" }
  | { kind: "do_cancel" }
  /** El cliente se arrepintió: la cita sigue. */
  | { kind: "keep_booking" }
  | { kind: "start_reschedule" }
  /** Está contestando los horarios para mover su cita: resolver cuál eligió. */
  | { kind: "reschedule_choice" }
  | { kind: "reschedule_declined" };

export function nextAgendaStep(input: { hasBooking: boolean; text: string; state: FlowState }): AgendaStep {
  const { hasBooking, text, state } = input;
  if (!hasBooking || !text.trim()) return { kind: "none" };

  if (state === "cancel_confirm") {
    if (wantsReschedule(text)) return { kind: "start_reschedule" };
    if (isNegative(text)) return { kind: "keep_booking" };
    if (isAffirmative(text)) return { kind: "do_cancel" };
    return { kind: "none" };
  }

  if (state === "reschedule_choice") {
    if (isNegative(text) && !/\d/.test(text)) return { kind: "reschedule_declined" };
    if (wantsToCancel([text]) && !wantsReschedule(text)) return { kind: "ask_cancel_confirm" };
    return { kind: "reschedule_choice" };
  }

  if (wantsReschedule(text)) return { kind: "start_reschedule" };
  if (wantsToCancel([text])) return { kind: "ask_cancel_confirm" };
  return { kind: "none" };
}
