import { cookies } from "next/headers";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { decryptSecret, type EncryptedValue } from "@/lib/crypto";
import { subscribePageWebhook, type FacebookPage } from "@/lib/meta/oauth";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";
import { saveMessengerCredentials } from "@/server/messenger/credentials";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ pageId: z.string().trim().min(1) });

/** Confirma la página elegida entre las pendientes de la cookie cifrada. */
export const POST = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger"))) return channelDisabledResponse();
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const jar = await cookies();
  const raw = jar.get("fb_oauth_pages")?.value;
  if (!raw) {
    return apiError(400, "invalid_session", "La sesión de conexión expiró; intenta de nuevo");
  }

  let pages: FacebookPage[];
  try {
    const enc = JSON.parse(raw) as EncryptedValue;
    pages = JSON.parse(decryptSecret(enc)) as FacebookPage[];
  } catch {
    return apiError(400, "invalid_session", "La sesión de conexión expiró; intenta de nuevo");
  }

  const page = pages.find((p) => p.id === body.data.pageId);
  if (!page) return apiError(404, "not_found", "Esa página no está en la lista");

  await subscribePageWebhook(page.id, page.access_token);
  await saveMessengerCredentials({
    organizationId: session.organizationId,
    pageId: page.id,
    pageName: page.name,
    token: page.access_token,
  });

  jar.delete("fb_oauth_pages");
  return Response.json({ ok: true, pageName: page.name });
});
