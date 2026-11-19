import { cookies } from "next/headers";
import { apiError, withCapability } from "@/lib/api";
import { decryptSecret, type EncryptedValue } from "@/lib/crypto";
import type { FacebookPage } from "@/lib/meta/oauth";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/**
 * Páginas pendientes de elegir tras el login. Nunca viaja el token: solo
 * id y nombre, lo mínimo para que el negocio reconozca su página.
 */
export const GET = withCapability("channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "messenger")))
    return channelDisabledResponse();

  const raw = (await cookies()).get("fb_oauth_pages")?.value;
  if (!raw) return Response.json({ pages: [] });

  try {
    const enc = JSON.parse(raw) as EncryptedValue;
    const pages = JSON.parse(decryptSecret(enc)) as FacebookPage[];
    return Response.json({ pages: pages.map((p) => ({ id: p.id, name: p.name })) });
  } catch {
    return apiError(400, "invalid_session", "La sesión de conexión expiró; intenta de nuevo");
  }
});
