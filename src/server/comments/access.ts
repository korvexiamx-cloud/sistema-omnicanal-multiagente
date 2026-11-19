import { getOrgEnabledChannels } from "@/server/channels/enabled";

/**
 * La sección Comentarios existe si el negocio tiene Facebook (Messenger) o
 * Instagram: son los dos canales de donde vienen. Lo decide el súper-admin por
 * cliente al asignarle canales.
 */
export async function commentsAvailable(organizationId: string): Promise<boolean> {
  const channels = await getOrgEnabledChannels(organizationId);
  return channels.has("messenger") || channels.has("instagram");
}

/** 404 y no 403: si el negocio no tiene esos canales, la sección no existe. */
export function commentsDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
