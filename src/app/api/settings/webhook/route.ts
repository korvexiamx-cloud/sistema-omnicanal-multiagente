import { withPage } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { facebookOAuthAvailable, instagramOAuthAvailable } from "@/lib/meta/oauth";
import { getMetaConfig } from "@/server/platform/meta-config";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/**
 * Datos del webhook para pegar en Meta o en el backend de la agencia (FR-043).
 *
 * Los canales opcionales comparten el segmento secreto y el verify token, pero
 * cada uno tiene su ruta: Meta configura el webhook de Messenger y el de
 * Instagram por separado (productos distintos de la misma app), así que aquí
 * viajan las tres URLs y la pantalla de cada canal enseña la suya. Las de un
 * canal apagado van en null: no existen en esta instancia (ADR-001).
 */
export const GET = withPage("settings-channels", async (session) => {
  const env = getEnv();
  const meta = await getMetaConfig();
  const base = env.APP_BASE_URL.replace(/\/$/, "");
  const url = `${base}/api/webhooks/wa/${env.META_WEBHOOK_VERIFY_TOKEN}`;
  return Response.json({
    url,
    instagramUrl: (await isChannelEnabledForOrg(session.organizationId, "instagram"))
      ? `${base}/api/webhooks/ig/${env.META_WEBHOOK_VERIFY_TOKEN}`
      : null,
    messengerUrl: (await isChannelEnabledForOrg(session.organizationId, "messenger"))
      ? `${base}/api/webhooks/messenger/${env.META_WEBHOOK_VERIFY_TOKEN}`
      : null,
    verifyToken: env.META_WEBHOOK_VERIFY_TOKEN,
    isHttps: url.startsWith("https://"),
    signatureLayer: Boolean(meta.webhookSecret),
    // 017/014 — Tech Provider: si el operador ya tiene su propia app de Meta
    // configurada, la UI ofrece "Continuar con Facebook/Instagram" en vez de
    // solo el pegado manual de token.
    facebookOAuthAvailable: await facebookOAuthAvailable(),
    instagramOAuthAvailable: await instagramOAuthAvailable(),
  });
});
