/**
 * 015 — El catálogo de conectores de agenda, sin dependencias de servidor.
 *
 * Vive en `lib/` por la misma razón que `lib/channels.ts`: la interfaz también
 * necesita saber qué conectores existen, cómo se llaman y qué prometen, para
 * que Ajustes → Agenda pueda ofrecerlos sin duplicar la lista a mano.
 *
 * Un conector es la forma en que la cita se convierte en una reunión. El motor
 * no sabe de proveedores: PREGUNTA capacidades, igual que el envío pregunta las
 * del canal. Agregar el tuyo en un fork es escribir su adaptador y declararlo
 * aquí — ver docs/adr-002-conectores-de-agenda.md.
 */

export type ConnectorId = "enlace-fijo" | "google-meet";

/** Orden en que se le presentan al operador. El soberano primero. */
export const CONNECTOR_ORDER: readonly ConnectorId[] = ["enlace-fijo", "google-meet"];

type ConnectorMeta = {
  label: string;
  /** Qué hace, en una línea, para la pantalla de Ajustes. */
  description: string;
  /** ¿Genera un link distinto por cita? (`enlace-fijo` no: es la sala de siempre.) */
  perBookingLink: boolean;
  /** ¿Reprogramar mueve la reunión en el proveedor? */
  updatesMeeting: boolean;
  /** ¿La cita aparece además en el calendario del dueño? */
  writesCalendarEvent: boolean;
  /**
   * ¿Habla con un servicio de terceros? Es la puerta constitucional: los
   * conectores externos existen solo apagados por defecto, aislados tras su
   * adaptador y degradando sin bloquear (Principio II, 1.4.0).
   */
  external: boolean;
};

export const CONNECTOR_META: Record<ConnectorId, ConnectorMeta> = {
  "enlace-fijo": {
    label: "Enlace fijo",
    description:
      "Tu sala de siempre: pegas la URL una vez y cada cita la reparte. Sin conectar nada.",
    perBookingLink: false,
    updatesMeeting: false,
    writesCalendarEvent: false,
    external: false,
  },
  "google-meet": {
    label: "Google Meet (un link por cita)",
    description:
      "Cada cita sale con su propio link de Google Meet, creado en el Google Calendar de quien atiende. Requiere que esa persona conecte su Google Calendar.",
    perBookingLink: true,
    updatesMeeting: true,
    writesCalendarEvent: true,
    external: true,
  },
};

export function isConnectorId(value: string): value is ConnectorId {
  return (CONNECTOR_ORDER as readonly string[]).includes(value);
}

/** El conector por defecto: el único que no depende de nadie. */
export const DEFAULT_CONNECTOR: ConnectorId = "enlace-fijo";

/**
 * Con qué conector nace la reunión de una cita: un servicio del Catálogo marcado «Con videollamada» lleva Google
 * Meet sin importar el conector general; los demás siguen el de Ajustes → Agenda (el enlace fijo, de fábrica).
 */
export function connectorForBooking(
  settingsConnector: ConnectorId,
  service: { videoCall?: boolean } | null | undefined
): ConnectorId {
  return service?.videoCall ? "google-meet" : settingsConnector;
}

/** El enlace de ejemplo que ve el Laboratorio cuando el conector de la cita es externo (Google Meet): no existe de verdad. */
export const SANDBOX_MEETING_LINK = "https://meet.google.com/xxx-xxxx-xxx";

/**
 * El enlace que lleva una cita de PRUEBA, para que el chat de prueba se vea como uno real. No habla con nadie:
 *  - conector propio (`enlace-fijo`): el mismo enlace fijo de Ajustes → Agenda (null si no hay);
 *  - conector externo (Google Meet…): un enlace de ejemplo, porque una simulación jamás crea una reunión de verdad.
 */
export function sandboxMeetingLink(connector: ConnectorId, fixedLink: string | null | undefined): string | null {
  if (CONNECTOR_META[connector].external) return SANDBOX_MEETING_LINK;
  return fixedLink?.trim() ? fixedLink.trim() : null;
}
