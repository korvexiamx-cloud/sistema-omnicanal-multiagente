import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { apiError, withCapability } from "@/lib/api";
import { instagramAuthUrl, instagramOAuthAvailable } from "@/lib/meta/oauth";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export const GET = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "instagram")))
    return channelDisabledResponse();
  if (!(await instagramOAuthAvailable())) {
    return apiError(404, "not_configured", "El login de Instagram no está configurado en esta instancia");
  }

  const state = randomBytes(16).toString("hex");
  (await cookies()).set("ig_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/oauth/instagram",
    maxAge: 600,
  });

  return Response.redirect(await instagramAuthUrl(state));
});
