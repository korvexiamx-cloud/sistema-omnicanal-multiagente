import { apiError, withCapability } from "@/lib/api";
import { getConversation } from "@/server/inbox/queries";
import { getViewer } from "@/server/inbox/access";
import { SendError, sendMediaMessage } from "@/server/inbox/send";
import { MEDIA_LIMITS, MediaValidationError } from "@/server/whatsapp/media";
import { AudioTranscodeError, toVoiceOgg } from "@/server/media/audio-transcode";
import { baseMime, needsVoiceTranscode } from "@/lib/voice-recorder";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SEND_ERROR_STATUS: Record<SendError["code"], number> = {
  sandbox_violation: 403,
  contact_blocked: 409,
  not_connected: 409,
  reconnect_required: 409,
  window_closed: 409,
  meta_error: 422,
  meta_unavailable: 503,
  upload_failed: 502,
};

/**
 * 008 — Envía un adjunto de archivo por la conversación (multipart):
 * `file` (binario, requerido) + `caption` (opcional). La validación de tipo y
 * tamaño ocurre ANTES de tocar Graph (413/415 con el límite en el mensaje).
 */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const conv = await getConversation(session.organizationId, id, await getViewer(session));
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");

  const form = await req.formData().catch(() => null);
  if (!form) {
    return apiError(400, "invalid", "Se esperaba multipart/form-data");
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return apiError(422, "invalid", "Falta el archivo (campo `file`)");
  }
  const captionRaw = form.get("caption");
  const caption =
    typeof captionRaw === "string" && captionRaw.trim()
      ? captionRaw.trim().slice(0, 1024)
      : undefined;

  let data = Buffer.from(await file.arrayBuffer());
  let mimeType = file.type || "application/octet-stream";
  let fileName = file.name || undefined;
  // Nota de voz grabada en el navegador: Chrome la deja en WebM/Opus y WhatsApp lo rechaza → Ogg/Opus.
  // Los demás audios se mandan con el tipo sin parámetros («audio/ogg;codecs=opus» → «audio/ogg»).
  if (/^(audio|video)\//.test(mimeType)) {
    try {
      if (needsVoiceTranscode(mimeType)) {
        // Una nota de voz de 5 min pesa ~1 MB: más de 16 MB no es una nota de voz, y no se le gasta ffmpeg.
        if (data.byteLength > MEDIA_LIMITS.audio.maxBytes) {
          return apiError(413, "too_large", "La nota de voz es demasiado larga (máx. 16 MB).");
        }
        data = await toVoiceOgg(data);
        mimeType = "audio/ogg";
        fileName = fileName?.replace(/\.webm$/i, ".ogg");
      } else if (mimeType.startsWith("audio/")) {
        mimeType = baseMime(mimeType);
      }
    } catch (err) {
      if (err instanceof AudioTranscodeError) {
        return apiError(422, "audio_transcode_failed", "No se pudo procesar la nota de voz. Intenta de nuevo o adjunta un archivo de audio.");
      }
      throw err;
    }
  }

  try {
    const result = await sendMediaMessage({
      sentByUserId: session.userId,
      conversationId: id,
      organizationId: session.organizationId,
      file: { data, mimeType, fileName },
      caption,
    });
    return Response.json({ messageId: result.messageId }, { status: 201 });
  } catch (err) {
    if (err instanceof MediaValidationError) {
      return apiError(
        err.code === "too_large" ? 413 : 415,
        err.code,
        err.message
      );
    }
    if (err instanceof SendError) {
      return apiError(SEND_ERROR_STATUS[err.code], err.code, err.message);
    }
    throw err;
  }
});
