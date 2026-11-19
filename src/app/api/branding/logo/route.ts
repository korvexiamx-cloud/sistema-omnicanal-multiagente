import { readMediaFile } from "@/server/whatsapp/media";
import { getSessionOrNull } from "@/lib/auth/session";
import { getBranding } from "@/server/branding";
import { SIDEBAR_LOGO_ASSET } from "@/lib/favicon";

export const dynamic = "force-dynamic";

/**
 * El logo del menú lateral. A diferencia del icono de la pestaña (siempre el
 * de la instancia, para no filtrar marca a login/otros negocios), este SÍ es
 * por organización — pero solo tiene sentido DENTRO del panel ya
 * autenticado, así que sale de la sesión y no de un parámetro adivinable:
 * sin sesión, no hay logo que mostrar.
 */
export async function GET(req: Request) {
  const cacheable = new URL(req.url).searchParams.has("v");
  const session = await getSessionOrNull({ allowLocked: true });
  if (!session?.organizationId) return new Response(null, { status: 404 });

  const branding = await getBranding(session.organizationId);
  if (!branding.sidebarLogo) return new Response(null, { status: 404 });

  try {
    const buf = await readMediaFile(session.organizationId, SIDEBAR_LOGO_ASSET);
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": branding.sidebarLogo.mime,
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
        "x-content-type-options": "nosniff",
        "cache-control": cacheable
          ? "public, max-age=31536000, immutable"
          : "public, max-age=60",
      },
    });
  } catch {
    // Archivo perdido (volumen sin montar, restauración a medias): 404 y que
    // el cliente caiga a la inicial generada, igual que sin logo subido.
    return new Response(null, { status: 404 });
  }
}
