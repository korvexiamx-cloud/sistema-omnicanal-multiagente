/**
 * Mensaje de «¿cómo te fue?» después de una cita (módulo puro).
 *
 * Es de las pocas cosas que dejan al cliente con buena impresión y no cuestan nada: el código sabe cuándo terminó la
 * cita y manda un mensaje fijo del negocio, sin modelo y sin tokens. Una vez por cita, solo con la ventana abierta.
 */

/** Cuánto después de TERMINAR la cita se manda. */
export const POST_SERVICE_DELAY_MINUTES = 120;
/** Pasado esto ya no se manda (un reinicio o un barrido tardío no debe mandar un «¿cómo te fue?» de hace días). */
export const POST_SERVICE_STALE_HOURS = 24;
/** Marca en `booking.reminders_sent` de que ya se atendió (enviado o descartado). */
export const POST_SERVICE_SENT_MARK = "post-service";

export const DEFAULT_POST_SERVICE_MESSAGE =
  "¡Hola {nombre}! 😊 ¿Cómo te fue con {servicio}? Si algo no quedó como esperabas, cuéntame y lo resolvemos.";

/** ¿Ya toca mandarlo (y todavía no es tarde)? `endsAt` = inicio + duración de la cita. */
export function postServiceDue(endsAt: Date, now: Date): boolean {
  const due = endsAt.getTime() + POST_SERVICE_DELAY_MINUTES * 60_000;
  const stale = due + POST_SERVICE_STALE_HOURS * 3_600_000;
  return now.getTime() >= due && now.getTime() < stale;
}

/** El mensaje con {nombre} y {servicio} llenos; sin el dato, la frase queda limpia. */
export function renderPostServiceMessage(
  template: string | null | undefined,
  vars: { nombre?: string | null; servicio?: string | null }
): string {
  const base = template?.trim() || DEFAULT_POST_SERVICE_MESSAGE;
  const nombre = vars.nombre?.trim();
  const servicio = vars.servicio?.trim();
  return base
    .replace(/\{nombre\}/gi, nombre ?? "")
    .replace(/\{servicio\}/gi, servicio ?? "tu cita")
    .replace(/¡Hola\s*!/g, "¡Hola!")
    .replace(/¡Hola\s+,/g, "¡Hola,")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .trim();
}
