import { apiError, withCapability } from "@/lib/api";
import { MetaApiError } from "@/lib/meta/client";
import { subscribePageWebhook } from "@/lib/meta/oauth";
import { getMessengerCredentialsByOrg } from "@/server/messenger/credentials";
import {
  channelDisabledResponse,
  isChannelEnabledForOrg,
} from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/**
 * Vuelve a suscribir la página con los campos actuales (incluye `message_echoes`:
 * lo que el negocio responde a mano desde Meta Business Suite). Usa el token ya
 * guardado, sin repetir el login de Facebook. Solo conexiones directas con Meta.
 */
export const POST = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger"))) {
    return channelDisabledResponse();
  }
  const creds = await getMessengerCredentialsByOrg(session.organizationId);
  if (!creds || creds.source !== "meta" || !creds.pageId) {
    return apiError(422, "not_meta", "Solo aplica a Messenger conectado directo con Meta");
  }
  try {
    await subscribePageWebhook(creds.pageId, creds.token);
  } catch (err) {
    const detail = err instanceof MetaApiError || err instanceof Error ? err.message : "";
    return apiError(502, "meta_error", `Meta rechazó la suscripción. ${detail}`.trim());
  }
  return Response.json({ ok: true });
});
