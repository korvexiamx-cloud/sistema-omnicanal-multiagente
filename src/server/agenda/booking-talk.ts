/**
 * Hablar de la cita que el cliente YA tiene — resuelto por el CÓDIGO, sin modelo ni lista de horarios.
 *
 * Después de agendar, el cliente suele escribir cosas como «¿ya quedó reservada la de las 5?», «¿a qué hora era?»,
 * «voy a llegar tarde». Sin esto el modelo las tomaba por «quiero horarios» y volvía a pegar la lista (o decía que esa
 * hora estaba libre, siendo la suya). Aquí se reconocen y se contestan con los datos reales de la cita.
 *
 * Módulo puro (sin BD ni red): lo usa el pipeline y las pruebas.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Avisa que se retrasa: «llego tarde», «voy tarde», «me voy a tardar», «no llego a tiempo». */
const RUNNING_LATE =
  /\b(llego tarde|llegare tarde|llegare un poco tarde|voy tarde|voy a llegar tarde|voy a llegar un poco tarde|ando tarde|me retraso|me voy a retrasar|me atraso|me voy a atrasar|me voy a tardar|voy a tardar|tardare|no llego a tiempo|no voy a llegar a tiempo|llegar un poco tarde|llego unos minutos tarde)\b/;

/** Pregunta por SU cita: si está reservada, a qué hora es, que se la confirmen. */
const ASKS_ABOUT_BOOKING = [
  /\b(mi cita|la cita|mi reservacion|mi reserva|mi turno)\b/,
  /\b(esta|estaba|quedo|quedaba|sigue|sigue en pie) (ya )?(reservad[oa]|agendad[oa]|apartad[oa]|confirmad[oa]|en pie)\b/,
  /\b(ya )?(quedo|quedaste|quede|tengo|tienes|tengo agendad[oa]|me agendaste|me apartaste)\b.{0,25}\b(cita|hora|horario|lugar|espacio|reservad[oa]|agendad[oa])\b/,
  /\ba que hora (es|era|quedo|quedamos|me toca|tengo)\b/,
  /\bque (dia|hora) (es|era|quedo|quedamos|me toca|tengo)\b/,
  /\bme (habias|dijiste|dijeron|confirmaste)\b/,
  /\bno esta (reservad[oa]|agendad[oa]|apartad[oa])\b/,
  /\bconfirm(a|ame|as|en)\b.{0,15}\b(cita|hora|horario)\b/,
];

/** Cosas que mezclan OTRA petición: ahí decide el turno normal. */
const MIXED =
  /\b(cancel\w*|reagend\w*|reprogram\w*|cambiar|mover|cambio|otro (dia|horario|hora)|precio|costo|cuesta|cuanto|pagar|factura)\b/;

/**
 * Un «sí, confírmame el cambio» / «confírmala» suelto, sin hora: con una cita ya firme no hay nada que confirmar. Se
 * le dice que ya está confirmada (antes el modelo volvía a pegar la lista de horarios).
 */
const BARE_CONFIRM =
  /^(?:(?:si|ok|okay|vale|va|listo|perfecto|claro|por favor)\s+)*confirm\w*(?:\s+(?:el|la|lo|por favor))*(?:\s+(?:cambio|cita|hora|horario|reserva|reservacion))?(?:\s+por favor)?$/;

export type BookingTalk = "late" | "about" | "confirm";

/** ¿Qué dice el cliente de su cita? null = no habla de ella (o pide otra cosa). */
export function bookingTalkKind(text: string | null | undefined): BookingTalk | null {
  if (!text) return null;
  const t = norm(text);
  if (!t || t.length > 140) return null;
  if (RUNNING_LATE.test(t)) return "late";
  if (BARE_CONFIRM.test(t)) return "confirm";
  if (MIXED.test(t)) return null;
  return ASKS_ABOUT_BOOKING.some((re) => re.test(t)) ? "about" : null;
}

/** Cómo se escribe la cita en una frase («de Servicio A, lun 12 oct, 17:00 con Ana»). */
function bookingPhrase(b: { serviceName: string | null; label: string; professionalName: string | null }): string {
  const que = b.serviceName ? `de ${b.serviceName}, ` : "";
  const con = b.professionalName ? ` con ${b.professionalName}` : "";
  return `${que}${b.label}${con}`;
}

export function bookingAnswerText(
  kind: BookingTalk,
  b: { serviceName: string | null; label: string; professionalName: string | null }
): string {
  const de = b.serviceName ? ` de ${b.serviceName}` : "";
  const con = b.professionalName ? ` con ${b.professionalName}` : "";
  if (kind === "late") {
    return `Gracias por avisar 🙏 Tu cita${de} es el ${b.label}${con}. Ya le aviso al equipo que llegas con un poco de retraso.`;
  }
  if (kind === "confirm") {
    return `Tu cita${de} ya está confirmada para el ${b.label}${con}. Si necesitas cambiarla o cancelarla, dímelo y con gusto lo hago.`;
  }
  return `Sí, tu cita${de} está agendada para el ${b.label}${con}. Si necesitas cambiarla o cancelarla, dímelo y con gusto lo hago.`;
}

/** Texto cuando el modelo quería volver a ofrecer horarios con una cita vigente y el cliente no los pidió. */
export function bookingStillStandsText(b: { serviceName: string | null; label: string; professionalName: string | null }): string {
  return `Tu cita sigue agendada: ${bookingPhrase(b)}. ¿Quieres cambiarla o te ayudo con algo más?`;
}

/** Nota para el reintento del modelo: ya tiene cita, responde lo que preguntó sin volver a listar horarios. */
export function hasBookingNote(b: { serviceName: string | null; label: string; professionalName: string | null }): string {
  return (
    `El cliente YA tiene una cita agendada: ${bookingPhrase(b)}. No le ofrezcas horarios (offer_slots) ni le digas que ` +
    `esa hora está libre: es SU cita. Responde exactamente lo que preguntó, en una o dos frases; solo si pide cambiarla o ` +
    `cancelarla usa reschedule_booking/cancel_booking. Mismo formato JSON.`
  );
}
