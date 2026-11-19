import { isValidSiteKey } from "@/lib/webchat";
import { SIDEBAR_LOGO_ASSET } from "@/lib/favicon";
import { getBranding } from "@/server/branding";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { getWebchatSettingsBySiteKey } from "@/server/webchat/settings";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ siteKey: string }> };

/**
 * El logo del negocio para el widget (lo pinta un <img> en la página de otro sitio, por eso no hay
 * sesión ni CORS). Es el mismo de Marca. Sin ejecutar nada: un SVG subido por el negocio se sirve con
 * una CSP vacía y, dentro de un <img>, el navegador tampoco corre scripts.
 */
export async function GET(_req: Request, { params }: Params) {
  const { siteKey } = await params;
  if (!isValidSiteKey(siteKey)) return new Response(null, { status: 404 });
  const site = await getWebchatSettingsBySiteKey(siteKey);
  if (!site || !site.enabled || !(await isChannelEnabledForOrg(site.organizationId, "webchat"))) {
    return new Response(null, { status: 404 });
  }
  const branding = await getBranding(site.organizationId).catch(() => null);
  if (!branding?.sidebarLogo) return new Response(null, { status: 404 });
  try {
    const buf = await readMediaFile(site.organizationId, SIDEBAR_LOGO_ASSET);
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": branding.sidebarLogo.mime,
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "cross-origin",
        "cache-control": "public, max-age=300",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
