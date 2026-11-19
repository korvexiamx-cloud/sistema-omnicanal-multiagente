import type { AgendaConnector, MeetingResult } from "@/server/agenda/connectors/types";
import { gcalConfigured } from "@/server/agenda/gcal/config";

/**
 * 015 — Google Meet: un enlace distinto por cita.
 *
 * Este conector NO habla con Google por su cuenta. El enlace de Meet nace como
 * `conferenceData` del evento que el espejo (`agenda/gcal/mirror.ts`) crea en el
 * Google Calendar de quien atiende: ahí viven la conexión OAuth y el refresh
 * token por persona, que el contrato de un conector (credenciales de la
 * organización) no tiene. Aquí solo se declara la intención —"esta cita lleva
 * Meet"— y la cita queda con `link_pending` hasta que el espejo trae el enlace.
 *
 * Es opcional y apagado por defecto (Principio II): sin la app OAuth de la
 * instancia (`GOOGLE_OAUTH_CLIENT_ID/SECRET`) o sin calendario conectado, la cita
 * se agenda igual, sin enlace, y el operador puede reintentar.
 */

export const googleMeetConnector: AgendaConnector<Record<string, never>> = {
  id: "google-meet",
  requiresCredentials: false,

  async createMeeting(): Promise<MeetingResult> {
    return { externalId: null, joinUrl: null };
  },

  // La reunión es el evento de Calendar: moverlo y borrarlo es trabajo del espejo.
  async updateMeeting() {},
  async deleteMeeting() {},

  async testConnection() {
    return gcalConfigured()
      ? { ok: true as const, detail: "Cada persona conecta su Google Calendar en Equipo → Agenda" }
      : { ok: false as const, error: "Esta instancia no tiene la app de Google configurada" };
  },
};
