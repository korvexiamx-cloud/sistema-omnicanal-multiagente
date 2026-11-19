import { cookies } from "next/headers";
import { apiError, withCapability } from "@/lib/api";
import { encryptSecret } from "@/lib/crypto";
import { getEnv } from "@/lib/env";
import {
  exchangeFacebookCode,
  exchangeLongLivedUserToken,
  listFacebookPages,
  MetaOAuthError,
  subscribePageWebhook,
} from "@/lib/meta/oauth";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";
import { saveMessengerCredentials } from "@/server/messenger/credentials";

export const dynamic = "force-dynamic";

function backTo(status: string): Response {
  const base = getEnv().APP_BASE_URL.replace(/\/$/, "");
  return Response.redirect(`${base}/canales/messenger?${status}`);
}

/**
 * Vuelta del diálogo de Facebook. Con UNA página se conecta sola; con varias,
 * el usuario elige en la UI y el token real nunca sale del servidor —
 * `pending` solo guarda la lista cifrada en una cookie de corta vida.
 */
export const GET = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger"))) return channelDisabledResponse();

  const url = new URL(req.url);
  if (url.searchParams.get("error")) {
    return backTo("error=cancelled");
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  const expected = jar.get("fb_oauth_state")?.value;
  jar.delete("fb_oauth_state");

  if (!code || !state || !expected || state !== expected) {
    return apiError(400, "invalid_state", "La sesión de conexión expiró; intenta de nuevo");
  }

  try {
    const shortToken = await exchangeFacebookCode(code);
    const userToken = await exchangeLongLivedUserToken(shortToken);
    const pages = await listFacebookPages(userToken);

    if (pages.length === 0) {
      return backTo("error=no_pages");
    }

    if (pages.length === 1) {
      const page = pages[0]!;
      await subscribePageWebhook(page.id, page.access_token);
      await saveMessengerCredentials({
        organizationId: session.organizationId,
        pageId: page.id,
        pageName: page.name,
        token: page.access_token,
      });
      return backTo("connected=1");
    }

    const enc = encryptSecret(JSON.stringify(pages));
    jar.set("fb_oauth_pages", JSON.stringify(enc), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api/oauth/facebook",
      maxAge: 600,
    });
    return backTo("pick=1");
  } catch (err) {
    const message = err instanceof MetaOAuthError ? err.message : "No se pudo conectar con Facebook";
    return backTo(`error=${encodeURIComponent(message)}`);
  }
});
