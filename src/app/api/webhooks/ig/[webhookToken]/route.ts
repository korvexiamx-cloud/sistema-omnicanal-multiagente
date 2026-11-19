import { after } from "next/server";
import { getEnv } from "@/lib/env";
import { getMetaConfig } from "@/server/platform/meta-config";
import { isValidSignature, isValidWebhookToken } from "@/server/inbox/webhook";
import { processMetaInstagramPayload } from "@/server/instagram/ingest";
import {
  channelDisabledResponse,
  isChannelEnabled,
} from "@/server/channels/enabled";

/**
 * 014 — Webhook público del canal de Instagram.
 *
 * Mismo patrón de dos capas que el de WhatsApp: el segmento [webhookToken]
 * debe coincidir (si no → 404 sin efectos), y encima la firma de Meta
 * (`object: "instagram"`).
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ webhookToken: string }> };

export async function GET(req: Request, { params }: Params) {
  if (!isChannelEnabled("instagram")) return channelDisabledResponse();
  const { webhookToken } = await params;
  const env = getEnv();
  if (!isValidWebhookToken(webhookToken, env.META_WEBHOOK_VERIFY_TOKEN)) {
    return new Response(null, { status: 404 });
  }

  // Handshake de Meta.
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === env.META_WEBHOOK_VERIFY_TOKEN) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response(null, { status: 403 });
}

export async function POST(req: Request, { params }: Params) {
  if (!isChannelEnabled("instagram")) return channelDisabledResponse();
  const { webhookToken } = await params;
  const env = getEnv();
  if (!isValidWebhookToken(webhookToken, env.META_WEBHOOK_VERIFY_TOKEN)) {
    return new Response(null, { status: 404 });
  }

  const rawBody = await req.text();

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    // Cuerpo ilegible: 200 igualmente para que Meta no reintente en vano.
    return Response.json({ received: true });
  }

  // Otro objeto (p. ej. `page`) no es de esta URL: se acusa recibo y se ignora.
  if ((payload as { object?: string } | null)?.object !== "instagram") {
    return Response.json({ received: true });
  }

  // Meta firma cada entrega con el App Secret, igual que en WhatsApp. Sin
  // esta capa, quien conozca la URL secreta puede inyectar DMs falsos: el
  // agente los contestaria enviando un DM REAL desde la cuenta del cliente
  // al destinatario que el atacante elija.
  // El login de Instagram tiene su propia app (y su propio secret): según el
  // producto, Meta firma con el de la app principal o con el de Instagram. Se
  // acepta cualquiera de los dos; ambos son secretos del operador.
  const cfg = await getMetaConfig();
  const signature = req.headers.get("x-hub-signature-256");
  const firmaValida =
    isValidSignature(rawBody, signature, cfg.webhookSecret) ||
    (cfg.instagram.appSecret !== undefined && isValidSignature(rawBody, signature, cfg.instagram.appSecret));
  if (!firmaValida) {
    console.warn("[ig] firma inválida en el webhook de Meta: revisa el App Secret en /admin/meta");
    return new Response(null, { status: 401 });
  }

  // Meta corta a los 5 segundos y reintenta: se acusa recibo YA y se procesa
  // fuera de la ruta.
  after(async () => {
    try {
      await processMetaInstagramPayload(payload);
    } catch (err) {
      console.error("[ig] error procesando payload:", err);
    }
  });

  return Response.json({ received: true });
}
