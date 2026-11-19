import { isWhatsappEnabled } from "@/server/org-features";
import { apiError, withCapability } from "@/lib/api";
import { MetaApiError } from "@/lib/meta/client";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import { subscribeAppToWabaStrict } from "@/server/whatsapp/connect";

export const dynamic = "force-dynamic";

/**
 * Vuelve a suscribir la app a la cuenta de WhatsApp Business con el token ya
 * guardado, sin repetir el alta con Meta. A diferencia del paso automático al
 * conectar (best-effort), aquí el fallo se le enseña al usuario. No cambia los
 * campos del webhook: esos viven en el panel de la app de Meta.
 */
export const POST = withCapability("channels", async (session) => {
  if (!(await isWhatsappEnabled(session.organizationId))) return new Response(null, { status: 404 });
  const creds = await getCredentialsByOrg(session.organizationId);
  if (!creds) return apiError(422, "not_connected", "WhatsApp no está conectado");
  try {
    await subscribeAppToWabaStrict(creds.wabaId, creds.token);
  } catch (err) {
    const detail = err instanceof MetaApiError || err instanceof Error ? err.message : "";
    return apiError(502, "meta_error", `Meta rechazó la suscripción. ${detail}`.trim());
  }
  return Response.json({ ok: true });
});
