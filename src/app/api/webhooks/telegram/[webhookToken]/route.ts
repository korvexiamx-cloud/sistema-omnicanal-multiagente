import { after } from "next/server";
import {
  channelDisabledResponse,
  isChannelEnabled,
  isChannelEnabledForOrg,
} from "@/server/channels/enabled";
import { getTelegramCredentialsByWebhookToken } from "@/server/telegram/credentials";
import { processTelegramUpdate, type TelegramUpdate } from "@/server/telegram/ingest";
import { safeEqual } from "@/server/inbox/webhook";

/**
 * Webhook público de Telegram — mismo patrón de dos capas que los demás: el
 * segmento [webhookToken] debe resolver a una conexión (si no, 404 sin
 * efectos), y encima el header `X-Telegram-Bot-Api-Secret-Token` debe
 * coincidir con el secreto que el CRM le dio a Telegram al registrar el
 * webhook (`setWebhook`) — es la única firma que esta API ofrece.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ webhookToken: string }> };

export async function POST(req: Request, { params }: Params) {
  if (!isChannelEnabled("telegram")) return channelDisabledResponse();

  const { webhookToken } = await params;
  const creds = await getTelegramCredentialsByWebhookToken(webhookToken);
  if (!creds) return new Response(null, { status: 404 });
  // El cliente pudo haber conectado Telegram y luego el súper-admin se lo
  // quitó de su plan (Ajustes → Clientes): sus mensajes dejan de procesarse
  // sin que nadie tenga que desconectar nada a mano.
  if (!(await isChannelEnabledForOrg(creds.organizationId, "telegram"))) {
    return channelDisabledResponse();
  }

  const secret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!secret || !safeEqual(secret, creds.webhookSecret)) {
    return new Response(null, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = await req.json();
  } catch {
    // body ilegible: 200 igualmente (Telegram reintenta si no responde 200)
    return Response.json({ ok: true });
  }

  after(async () => {
    try {
      await processTelegramUpdate(creds.organizationId, update);
    } catch (err) {
      console.error("[telegram] error procesando update:", err);
    }
  });

  return Response.json({ ok: true });
}
