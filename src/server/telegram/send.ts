import { sendTelegramMedia, sendTelegramMessage, TelegramApiError } from "@/server/telegram/client";
import type { TelegramCredentials } from "@/server/telegram/credentials";

type TelegramSendResult = { platformMessageId: string };

/** Envía texto. Sin ventana de servicio ni etiquetas: Telegram no las tiene. */
export async function sendTelegramText(input: {
  credentials: TelegramCredentials;
  chatId: string;
  text: string;
}): Promise<TelegramSendResult> {
  try {
    const res = await sendTelegramMessage(input.credentials.botToken, input.chatId, input.text);
        return { platformMessageId: `tg_${input.chatId}_${res.message_id}` };
  } catch (err) {
    if (err instanceof TelegramApiError) throw err;
    throw new TelegramApiError("No se pudo enviar el mensaje por Telegram");
  }
}

/** Envía foto, video o nota de voz (con pie de foto opcional) en un solo mensaje de Telegram. */
export async function sendTelegramMediaMessage(input: {
  credentials: TelegramCredentials;
  chatId: string;
  kind: "photo" | "video" | "voice" | "document";
  file: { data: Buffer; mimeType: string; fileName?: string };
  caption?: string;
}): Promise<TelegramSendResult> {
  try {
    const res = await sendTelegramMedia(
      input.credentials.botToken,
      input.chatId,
      input.kind,
      input.file,
      input.caption
    );
        return { platformMessageId: `tg_${input.chatId}_${res.message_id}` };
  } catch (err) {
    if (err instanceof TelegramApiError) throw err;
    throw new TelegramApiError("No se pudo enviar el adjunto por Telegram");
  }
}
