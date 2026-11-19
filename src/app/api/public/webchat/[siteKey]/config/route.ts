import { jsonCors, openWebchatGate, preflight } from "@/server/webchat/public-api";
import { getEnv } from "@/lib/env";
import { getBranding } from "@/server/branding";
import type { WebchatPublicConfig } from "@/lib/webchat";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ siteKey: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

/** Aspecto del widget. Público: solo trae lo que ya se ve en la página (nada de la organización). */
export async function GET(req: Request, { params }: Params) {
  const { siteKey } = await params;
  const gate = await openWebchatGate(req, siteKey);
  if (!gate.ok) return gate.response;
  const { site } = gate;
  const branding = await getBranding(site.organizationId).catch(() => null);
  const hasLogo = Boolean(branding?.sidebarLogo);
  const config: WebchatPublicConfig = {
    title: site.title,
    welcome: site.welcome,
    color: site.color,
    position: site.position,
    askName: site.askName,
    logo: hasLogo ? `${getEnv().APP_BASE_URL.replace(/\/+$/, "")}/api/public/webchat/${siteKey}/logo` : null,
  };
  return jsonCors(config, gate.cors);
}
