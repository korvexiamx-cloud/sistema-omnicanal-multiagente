import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { channelDisabledResponse, isChannelEnabledForOrg } from "@/server/channels/enabled";
import {
  botTokenLast4,
  getTelegramCredentialsByOrg,
  saveTelegramCredentials,
} from "@/server/telegram/credentials";
import { getMe, setWebhook, TelegramApiError } from "@/server/telegram/client";

export const dynamic = "force-dynamic";

/** Conexión del bot de Telegram. El token entra y no vuelve a salir. */
export const GET = withPage("settings-channels", async (session) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "telegram"))) return channelDisabledResponse();
  const creds = await getTelegramCredentialsByOrg(session.organizationId);
  if (!creds) return Response.json({ connection: null });
  return Response.json({
    connection: {
      status: creds.status,
      botTokenLast4: botTokenLast4(creds.botToken),
      botUsername: creds.botUsername,
    },
  });
});

const putSchema = z.object({ botToken: z.string().trim().min(1) });

/**
 * Guarda el token y registra el webhook — a diferencia de WhatsApp/Instagram,
 * aquí no hay dashboard donde el dueño pegue la URL a mano: el CRM se la dice
 * al bot con `setWebhook` en el mismo paso.
 */
export const PUT = withCapability("channels", async (session, req: Request) => {
  if (!(await isChannelEnabledForOrg(session.organizationId, "telegram"))) return channelDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  let bot: { username: string };
  try {
    bot = await getMe(body.data.botToken);
  } catch {
    return apiError(422, "telegram_invalid", "El token del bot no es válido");
  }

  const { webhookToken, webhookSecret } = await saveTelegramCredentials({
    organizationId: session.organizationId,
    botToken: body.data.botToken,
    botUsername: bot.username,
  });

  const webhookUrl = `${getEnv().APP_BASE_URL}/api/webhooks/telegram/${webhookToken}`;
  try {
    await setWebhook(body.data.botToken, webhookUrl, webhookSecret);
  } catch (err) {
    const detail = err instanceof TelegramApiError ? err.message : "error desconocido";
    return apiError(
      502,
      "telegram_webhook_failed",
      `El token es válido pero no se pudo registrar el webhook: ${detail}`
    );
  }

  return Response.json({
    connection: {
      status: "connected",
      botTokenLast4: botTokenLast4(body.data.botToken),
      botUsername: bot.username,
    },
  });
});
