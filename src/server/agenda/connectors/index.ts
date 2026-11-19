import { type ConnectorId } from "@/lib/agenda-connectors";
import type { CalendarSettings } from "@/server/agenda/settings";
import {
  ConnectorError,
  type AgendaConnector,
  type MeetingRequest,
  type MeetingResult,
  type TestConnectionResult,
} from "@/server/agenda/connectors/types";
import { enlaceFijoConnector } from "@/server/agenda/connectors/enlace-fijo";
import { googleMeetConnector } from "@/server/agenda/connectors/google-meet";

/**
 * 015 — El catálogo de conectores y la ÚNICA puerta por la que el motor habla
 * con un proveedor.
 *
 * Hoy solo existe `enlace-fijo` (tu sala de siempre; no habla con nadie). Los
 * conectores de Zoom y Google Meet se retiraron: no tenían forma de
 * configurarse desde la interfaz. El servicio de citas sigue sin conocer
 * credenciales ni proveedores: pide "entrega esta reunión" y aquí se resuelve.
 * Agregar un conector en un fork = su adaptador, su tabla de credenciales y una
 * rama de este `switch`.
 */

/** Un conector con sus credenciales ya resueltas: el genérico queda borrado. */
type BoundConnector = {
  id: ConnectorId;
  createMeeting(req: MeetingRequest): Promise<MeetingResult>;
  updateMeeting(
    externalId: string,
    req: Pick<MeetingRequest, "startUtc" | "durationMinutes" | "timezone">
  ): Promise<void>;
  deleteMeeting(externalId: string): Promise<void>;
  testConnection(): Promise<TestConnectionResult>;
  /** Solo si el conector la implementa (enlaces asíncronos). */
  refreshMeeting?: (externalId: string) => Promise<MeetingResult>;
};

function bind<C>(conn: AgendaConnector<C>, creds: C): BoundConnector {
  const refresh = conn.refreshMeeting;
  return {
    id: conn.id,
    createMeeting: (req) => conn.createMeeting(creds, req),
    updateMeeting: (externalId, req) =>
      conn.updateMeeting(creds, externalId, req),
    deleteMeeting: (externalId) => conn.deleteMeeting(creds, externalId),
    testConnection: () => conn.testConnection(creds),
    refreshMeeting: refresh
      ? (externalId) => refresh.call(conn, creds, externalId)
      : undefined,
  };
}

/**
 * Resuelve el conector pedido con las credenciales de esta organización.
 *
 * Lanza `ConnectorError` si el conector no está disponible o le faltan
 * credenciales. El motor traduce esa excepción a "cita creada con enlace
 * pendiente", que es honesto — en vez de entregar en silencio el enlace de
 * otro conector.
 */
export async function bindConnector(
  _organizationId: string,
  connectorId: ConnectorId,
  settings: CalendarSettings
): Promise<BoundConnector> {
  switch (connectorId) {
    case "enlace-fijo":
      return bind(enlaceFijoConnector, { meetingLink: settings.meetingLink });
    case "google-meet":
      return bind(googleMeetConnector, {});
    default:
      throw new ConnectorError(connectorId, "Conector no disponible");
  }
}
