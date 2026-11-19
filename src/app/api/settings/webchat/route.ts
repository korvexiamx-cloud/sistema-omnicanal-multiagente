import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";
import { ensureWebchatSettings, updateWebchatSettings } from "@/server/webchat/settings";
import { embedSnippet, isValidColor, parseOrigins, WEBCHAT_MAX_ORIGINS } from "@/lib/webchat";

export const dynamic = "force-dynamic";

function view(site: Awaited<ReturnType<typeof ensureWebchatSettings>>) {
  return {
    enabled: site.enabled,
    title: site.title,
    welcome: site.welcome,
    color: site.color,
    position: site.position,
    askName: site.askName,
    allowedOrigins: parseOrigins(site.allowedOrigins),
    siteKey: site.siteKey,
    snippet: embedSnippet(getEnv().APP_BASE_URL, site.siteKey),
  };
}

/** Configuración del Chat web y el código que se pega en la página. La primera vez crea la llave del sitio. */
export const GET = withPage("settings-channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "webchat"))) return channelDisabledResponse();
  return Response.json({ settings: view(await ensureWebchatSettings(session.organizationId)) });
});

const putSchema = z.object({
  enabled: z.boolean().optional(),
  title: z.string().trim().min(1).max(60).optional(),
  welcome: z.string().trim().max(300).optional(),
  color: z.string().refine(isValidColor, "Color inválido (usa #RRGGBB)").optional(),
  position: z.enum(["right", "left"]).optional(),
  askName: z.boolean().optional(),
  /** Páginas donde puede aparecer el chat (una por línea). Vacío = cualquiera. */
  allowedOrigins: z.string().max(2000).optional(),
});

export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "webchat"))) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  const patch: Parameters<typeof updateWebchatSettings>[1] = { ...body.data, allowedOrigins: undefined };
  delete (patch as Record<string, unknown>).allowedOrigins;
  if (body.data.allowedOrigins !== undefined) {
    const raw = body.data.allowedOrigins.split(/[\s,;]+/).filter(Boolean);
    const origins = parseOrigins(body.data.allowedOrigins);
    if (origins.length < raw.length && raw.length <= WEBCHAT_MAX_ORIGINS) {
      return apiError(422, "origin_invalid", "Alguna página no es válida: escribe la dirección, por ejemplo https://tusitio.com");
    }
    patch.allowedOrigins = origins.join("\n");
  }
  const site = await updateWebchatSettings(session.organizationId, patch);
  return Response.json({ settings: view(site) });
});
