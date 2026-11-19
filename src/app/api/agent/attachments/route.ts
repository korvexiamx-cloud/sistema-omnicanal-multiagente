import { randomBytes } from "node:crypto";
import { apiError, withCapability } from "@/lib/api";
import {
  ATTACHMENT_FILE_PREFIX,
  MAX_ATTACHMENT_FILE_BYTES,
  fileKindOf,
  sniffAttachmentMime,
} from "@/lib/message-attachments";
import { BodyTooLargeError, readBodyCapped } from "@/lib/read-body";
import { saveMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

/**
 * Sube un archivo para adjuntarlo a un mensaje fijo o a una respuesta del Conocimiento (cuerpo crudo, nombre en
 * `?name=`). El tipo sale de los BYTES; imagen, video, audio o PDF de hasta 16 MB.
 */
export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  // Tope en streaming: se revisa Content-Length y, si falta o miente, se corta al pasar el límite.
  let data: Buffer;
  try {
    data = await readBodyCapped(req, MAX_ATTACHMENT_FILE_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return apiError(413, "too_large", "El archivo pesa más de 16 MB.");
    throw err;
  }
  if (data.byteLength === 0) return apiError(422, "invalid", "El archivo está vacío.");
  if (data.byteLength > MAX_ATTACHMENT_FILE_BYTES) return apiError(413, "too_large", "El archivo pesa más de 16 MB.");
  const mime = sniffAttachmentMime(data);
  if (!mime || !fileKindOf(mime)) {
    return apiError(415, "unsupported", "Solo imágenes (JPG, PNG, WebP), videos (MP4), audios (OGG, MP3, M4A) o PDF.");
  }
  const rawName = new URL(req.url).searchParams.get("name") ?? "archivo";
  const name = rawName.replace(/[\/\u0000-\u001f]/g, "_").slice(0, 120).trim() || "archivo";
  const assetId = `${ATTACHMENT_FILE_PREFIX}${randomBytes(9).toString("base64url")}`;
  await saveMediaFile(session.organizationId, assetId, data);
  return Response.json({ attachment: { type: "file", assetId, mime, name } }, { status: 201 });
});
