import { apiError, withCapability } from "@/lib/api";
import { MetaOAuthError, subscribeInstagramWebhook } from "@/lib/meta/oauth";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import {
  channelDisabledResponse,
  isChannelEnabledForOrg,
} from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/**
 * Vuelve a suscribir la cuenta a los webhooks `messages`/`comments` con el
 * token ya guardado, sin repetir el login de Instagram. Solo conexiones
 * directas con Meta (mismo patrón que `settings/messenger/resubscribe`).
 */
export const POST = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "instagram"))) {
    return channelDisabledResponse();
  }
  const creds = await getInstagramCredentialsByOrg(session.organizationId);
  if (!creds || creds.source !== "meta" || !creds.igUserId) {
    return apiError(422, "not_meta", "Solo aplica a Instagram conectado directo con Meta");
  }
  try {
    await subscribeInstagramWebhook(creds.igUserId, creds.token);
  } catch (err) {
    const detail = err instanceof MetaOAuthError || err instanceof Error ? err.message : "";
    return apiError(502, "meta_error", `Meta rechazó la suscripción. ${detail}`.trim());
  }
  return Response.json({ ok: true });
});
