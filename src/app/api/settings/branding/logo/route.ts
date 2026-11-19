import { rm } from "node:fs/promises";
import { apiError, withCapability } from "@/lib/api";
import { SIDEBAR_LOGO_ASSET, MAX_FAVICON_BYTES, sniffFaviconMime } from "@/lib/favicon";
import { getBranding, saveBranding } from "@/server/branding";
import { mediaFilePath, saveMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

/**
 * Logo del menú lateral, por organización. A diferencia del icono de la
 * pestaña (solo el propietario), cualquier manager de SU organización lo
 * cambia — es la marca de su propio panel, no de la instancia.
 */
export const PUT = withCapability("company_config", async (session, req: Request) => {
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength === 0) {
    return apiError(422, "empty", "No llegó ningún archivo");
  }
  if (buf.byteLength > MAX_FAVICON_BYTES) {
    return apiError(
      413,
      "too_large",
      `El logo no puede pasar de ${Math.round(MAX_FAVICON_BYTES / 1024)} KB`
    );
  }

  const mime = sniffFaviconMime(buf);
  if (!mime) {
    return apiError(
      422,
      "unsupported",
      "Formato no reconocido. Usa PNG, SVG, ICO, JPEG o WebP."
    );
  }

  await saveMediaFile(session.organizationId, SIDEBAR_LOGO_ASSET, buf);

  const branding = await getBranding(session.organizationId);
  const version = Date.now();
  await saveBranding(session.organizationId, {
    ...branding,
    sidebarLogo: { mime, version },
  });

  return Response.json({ sidebarLogo: { mime, version } });
});

export const DELETE = withCapability("company_config", async (session) => {
  const branding = await getBranding(session.organizationId);
  await saveBranding(session.organizationId, { ...branding, sidebarLogo: null });
  await rm(mediaFilePath(session.organizationId, SIDEBAR_LOGO_ASSET), {
    force: true,
  }).catch(() => null);

  return Response.json({ sidebarLogo: null });
});
