import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { apiError, withCapability } from "@/lib/api";
import { facebookAuthUrl, facebookOAuthAvailable } from "@/lib/meta/oauth";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/** Nonce anti-CSRF: se compara al volver del diálogo de Facebook. */
export const GET = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger")))
    return channelDisabledResponse();
  if (!(await facebookOAuthAvailable())) {
    return apiError(404, "not_configured", "El login de Facebook no está configurado en esta instancia");
  }

  const state = randomBytes(16).toString("hex");
  (await cookies()).set("fb_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/oauth/facebook",
    maxAge: 600,
  });

  return Response.redirect(await facebookAuthUrl(state));
});
