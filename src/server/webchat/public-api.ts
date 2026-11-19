import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { clientIp as sharedClientIp } from "@/lib/client-ip";
import { getWebchatSettingsBySiteKey, type WebchatSettings } from "@/server/webchat/settings";
import { isValidSiteKey, originAllowed, parseOrigins } from "@/lib/webchat";

/**
 * Chat web — puerta común de las rutas PÚBLICAS (sin sesión: las llama el widget desde la página
 * de otro sitio). Resuelve el sitio por su llave, exige que el canal esté encendido para la
 * organización y que la página de origen esté permitida, y arma las cabeceras CORS.
 */

export type WebchatGate =
  | { ok: true; site: WebchatSettings; cors: Record<string, string> }
  | { ok: false; response: Response };

export function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "access-control-allow-origin": origin ?? "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    vary: "Origin",
    "cache-control": "no-store",
  };
}

export function preflight(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

export function jsonCors(body: unknown, cors: Record<string, string>, status = 200): Response {
  return Response.json(body, { status, headers: cors });
}

export async function openWebchatGate(req: Request, siteKey: string): Promise<WebchatGate> {
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin);
  const notFound = { ok: false as const, response: new Response(null, { status: 404, headers: cors }) };
  if (!isValidSiteKey(siteKey)) return notFound;

  const site = await getWebchatSettingsBySiteKey(siteKey);
  if (!site || !site.enabled) return notFound;
  if (!(await isChannelEnabledForOrg(site.organizationId, "webchat"))) return notFound;

  if (!originAllowed(parseOrigins(site.allowedOrigins), origin)) {
    return { ok: false, response: new Response(null, { status: 403, headers: cors }) };
  }
  return { ok: true, site, cors };
}

/**
 * IP de quien llama, para limitar el ritmo. Antes tomaba `cf-connecting-ip` o el PRIMER `x-forwarded-for`, que el cliente
 * escribe a su gusto: rotarlo evadía el límite. Ahora es la misma IP de confianza que usan el login y el API del bot
 * (`x-real-ip` del proxy o el último `x-forwarded-for`).
 */
export function clientIp(req: Request): string {
  return sharedClientIp(req.headers);
}
