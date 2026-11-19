import { isValidSiteKey, isValidVisitorId } from "@/lib/webchat";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { findVisitorMedia } from "@/server/webchat/service";
import { getWebchatSettingsBySiteKey } from "@/server/webchat/settings";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ siteKey: string; assetId: string }> };

/**
 * Archivo que el negocio le mandó al visitante (`?v=<visitorId>`). Lo piden etiquetas <img>, <video>,
 * <audio> y enlaces de la página de otro sitio, por eso no hay sesión ni CORS: la protección es la
 * llave secreta del visitante, que debe ser la de la conversación donde está el archivo.
 */
export async function GET(req: Request, { params }: Params) {
  const { siteKey, assetId } = await params;
  const visitorId = new URL(req.url).searchParams.get("v");
  if (!isValidSiteKey(siteKey) || !isValidVisitorId(visitorId) || !/^[a-z0-9_]{6,60}$/i.test(assetId)) {
    return new Response(null, { status: 404 });
  }
  const site = await getWebchatSettingsBySiteKey(siteKey);
  if (!site || !site.enabled || !(await isChannelEnabledForOrg(site.organizationId, "webchat"))) {
    return new Response(null, { status: 404 });
  }
  const asset = await findVisitorMedia({ organizationId: site.organizationId, visitorId, assetId });
  if (!asset?.mimeType) return new Response(null, { status: 404 });

  let buf: Buffer;
  try {
    buf = await readMediaFile(site.organizationId, assetId);
  } catch {
    return new Response(null, { status: 404 });
  }

  // Fotos, videos y audios se ven en el chat; lo demás (PDF, Word…) siempre baja como descarga.
  const inline = asset.kind === "image" || asset.kind === "video" || asset.kind === "audio";
  const safeName = (asset.fileName ?? "archivo").replace(/[^\w.\- ]+/g, "_").slice(0, 100);
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": asset.mimeType,
      "content-disposition": inline ? "inline" : `attachment; filename="${safeName}"`,
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "cross-origin",
      "cache-control": "private, max-age=3600",
    },
  });
}
