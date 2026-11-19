import { publicacionesDisabledResponse, publicacionesEnabledFor } from "@/server/publications/flag";
import { apiError, withManager } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import {
  PUBLICATION_IMAGE_MAX_BYTES,
  PUBLICATION_IMAGE_MIMES,
  PUBLICATION_VIDEO_MAX_BYTES,
  PUBLICATION_VIDEO_MIMES,
} from "@/lib/publications";
import { saveMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

/**
 * Sube la foto o el video de una publicación (multipart, campo `file`). Se guarda
 * en el disco local como cualquier adjunto; Meta lo descarga luego por una URL
 * firmada de vida corta (`/api/public/media`).
 */
export const POST = withManager(async (session, req: Request) => {
  if (!publicacionesEnabledFor(session.organizationId)) return publicacionesDisabledResponse();
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return apiError(422, "invalid", "Falta el archivo (campo `file`)");

  const mime = file.type;
  const isImage = PUBLICATION_IMAGE_MIMES.includes(mime);
  const isVideo = PUBLICATION_VIDEO_MIMES.includes(mime);
  if (!isImage && !isVideo) {
    return apiError(415, "unsupported_type", "Usa una foto JPG/PNG o un video MP4/MOV");
  }
  const max = isImage ? PUBLICATION_IMAGE_MAX_BYTES : PUBLICATION_VIDEO_MAX_BYTES;
  if (file.size > max) {
    return apiError(413, "too_large", `El archivo excede ${Math.round(max / 1024 / 1024)} MB`);
  }

  const id = newId("mediaAsset");
  const storagePath = await saveMediaFile(session.organizationId, id, Buffer.from(await file.arrayBuffer()));
  await getDb().insert(schema.mediaAsset).values({
    id,
    organizationId: session.organizationId,
    kind: isImage ? "image" : "video",
    mimeType: mime,
    fileName: file.name || null,
    fileSize: file.size,
    storagePath,
    fetchStatus: "available",
  });
  return Response.json({ id, kind: isImage ? "image" : "video" }, { status: 201 });
});
