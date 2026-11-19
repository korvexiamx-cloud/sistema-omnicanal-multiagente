import { cookies } from "next/headers";
import { apiError, withCapability } from "@/lib/api";
import { getEnv } from "@/lib/env";
import {
  exchangeInstagramCode,
  exchangeLongLivedInstagramToken,
  fetchInstagramProfile,
  MetaOAuthError,
  subscribeInstagramWebhook,
} from "@/lib/meta/oauth";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";
import { saveInstagramCredentials } from "@/server/instagram/credentials";

export const dynamic = "force-dynamic";

function backTo(status: string): Response {
  const base = getEnv().APP_BASE_URL.replace(/\/$/, "");
  return Response.redirect(`${base}/canales/instagram?${status}`);
}

/**
 * Vuelta del diálogo de Instagram. A diferencia de Facebook no hay páginas
 * que elegir: el login autoriza exactamente la cuenta con la que se entró.
 */
export const GET = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "instagram"))) return channelDisabledResponse();

  const url = new URL(req.url);
  if (url.searchParams.get("error")) {
    return backTo("error=cancelled");
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  const expected = jar.get("ig_oauth_state")?.value;
  jar.delete("ig_oauth_state");

  if (!code || !state || !expected || state !== expected) {
    return apiError(400, "invalid_state", "La sesión de conexión expiró; intenta de nuevo");
  }

  try {
    const short = await exchangeInstagramCode(code);
    const longLived = await exchangeLongLivedInstagramToken(short.access_token);
    const { username, accountId } = await fetchInstagramProfile(longLived);
    // El webhook identifica la cuenta por su id profesional (1784…), no por el
    // id que devuelve el intercambio del código.
    const igUserId = accountId ?? short.user_id;

    await saveInstagramCredentials({
      organizationId: session.organizationId,
      igUserId,
      username,
      token: longLived,
    });

    // Sin esto el token queda guardado pero Meta nunca entrega los DM (la
    // cuenta se ve "conectada" en el CRM y aun así no llega nada).
    try {
      await subscribeInstagramWebhook(igUserId, longLived);
    } catch (err) {
      console.warn(
        "[ig] no se pudo suscribir la cuenta al webhook tras conectar:",
        err instanceof Error ? err.message : err
      );
    }

    return backTo("connected=1");
  } catch (err) {
    const message = err instanceof MetaOAuthError ? err.message : "No se pudo conectar con Instagram";
    return backTo(`error=${encodeURIComponent(message)}`);
  }
});
