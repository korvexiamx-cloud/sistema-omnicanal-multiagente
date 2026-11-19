import { MEDIA_LIMITS } from "@/server/whatsapp/media";
import { TG_PREFIX } from "@/server/inbox/identity";
import { ingestInboundMessage } from "@/server/inbox/ingest";
import { getTelegramCredentialsByOrg } from "@/server/telegram/credentials";
import { downloadTelegramFile, fetchTelegramProfilePhoto } from "@/server/telegram/client";

/**
 * Adaptador de entrada del canal de Telegram — un solo formato, sin las dos
 * fuentes que tienen Instagram/Messenger (Telegram solo usa el token del bot).
 */

type TelegramFile = {
  file_id?: string;
  file_unique_id?: string;
  mime_type?: string;
  file_size?: number;
};

export type TelegramUpdate = {
  update_id?: number;
  message?: {
    message_id?: number;
    from?: { id?: number; first_name?: string; last_name?: string; username?: string };
    chat?: { id?: number };
    date?: number;
    text?: string;
    voice?: TelegramFile;
    audio?: TelegramFile;
  };
};

/** Nombre a mostrar: nombre completo si lo hay, si no el @username. */
function displayName(from: NonNullable<TelegramUpdate["message"]>["from"]): string | null {
  if (!from) return null;
  const full = [from.first_name, from.last_name].filter(Boolean).join(" ").trim();
  if (full) return full;
  return from.username ? `@${from.username}` : null;
}

export async function processTelegramUpdate(
  organizationId: string,
  update: TelegramUpdate
): Promise<void> {
  const msg = update.message;
  const chatId = msg?.chat?.id;
  const messageId = msg?.message_id;
  if (!chatId || !messageId) return; // otro tipo de update (edited_message, etc.): fuera de alcance

  const voice = msg?.voice ?? msg?.audio;
  if (typeof msg?.text !== "string" && !voice?.file_id) return; // resto: fuera de alcance por ahora

  const identity = {
    identity: `${TG_PREFIX}${chatId}`,
    channel: "telegram" as const,
    phone: null,
    waUserId: null,
    profileName: displayName(msg?.from),
    // Perezosa: solo se pide la foto cuando toca refrescarla (máx. cada 7 días).
    photo: msg?.from?.id
      ? async () => {
          const creds = await getTelegramCredentialsByOrg(organizationId);
          return creds ? fetchTelegramProfilePhoto(creds.botToken, msg.from!.id!) : null;
        }
      : undefined,
  };
  // message_id solo es único DENTRO de un chat, y chatId (para un chat
  // privado) es el mismo user.id de Telegram del humano sin importar con qué
  // bot/tenant hable — nunca asumas que este id es único en toda la
  // instancia. La dedup real vive en el índice único compuesto
  // (organization_id, wa_message_id) de la tabla message.
  const waMessageId = `tg_${chatId}_${messageId}`;
  const timestamp = String(msg?.date ?? Math.floor(Date.now() / 1000));

  if (voice?.file_id) {
    // A diferencia de Graph (WhatsApp), la Bot API no tiene descarga
    // on-demand desde la UI: se baja aquí mismo, antes de ingerir, para que
    // el mensaje entre con el audio ya listo para transcribir.
    const creds = await getTelegramCredentialsByOrg(organizationId);
    if (!creds) return;
    try {
      const { data, mimeType } = await downloadTelegramFile(
        creds.botToken,
        voice.file_id,
        MEDIA_LIMITS.audio.maxBytes
      );
      await ingestInboundMessage({
        organizationId,
        identity,
        waMessageId,
        type: "audio",
        text: null,
        timestamp,
        threadRef: null,
        media: {
          kind: "audio",
          waMediaId: voice.file_id,
          mimeType: voice.mime_type ?? mimeType ?? "audio/ogg",
          fileName: null,
          caption: null,
          payload: null,
          fetchStatus: "available",
          data,
        },
      });
    } catch (err) {
      console.warn(`[telegram] no se pudo descargar la nota de voz ${voice.file_id}:`, err);
    }
    return;
  }

  await ingestInboundMessage({
    organizationId,
    identity,
    waMessageId,
    type: "text",
    text: msg!.text!,
    timestamp,
    threadRef: null,
  });
}
