import { rm } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { apiError, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { IMAGE_MIMES, MAX_CATALOG_IMAGE_BYTES, sniffImageMime } from "@/lib/image";
import { MAX_VIDEO_BYTES, MAX_VIDEO_UPLOAD_BYTES } from "@/lib/video";
import { compressVideo, VideoTranscodeError } from "@/server/media/video-transcode";
import { BodyTooLargeError, readBodyCapped } from "@/lib/read-body";
import { mediaFilePath, readMediaFile, saveMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Una entrada, un archivo: mismo id en ambos lugares, sin tabla intermedia. */
function assetId(entryId: string): string {
  return `kb-${entryId}`;
}

async function findOwnEntry(organizationId: string, id: string) {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.kbEntry.id,
      kind: schema.kbEntry.kind,
      mediaMime: schema.kbEntry.mediaMime,
    })
    .from(schema.kbEntry)
    .where(
      scoped(schema.kbEntry.organizationId, organizationId, eq(schema.kbEntry.id, id))
    )
    .limit(1);
  return rows[0] ?? null;
}

/** El adjunto (imagen o video) de la entrada. Ruta autenticada, no pública. */
export const GET = withPage("agent", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await findOwnEntry(session.organizationId, id);
  if (!entry) return apiError(404, "not_found", "Entrada no encontrada");
  if (!entry.mediaMime) return apiError(404, "not_found", "Sin adjunto");

  try {
    const buf = await readMediaFile(session.organizationId, assetId(id));
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": entry.mediaMime,
        "x-content-type-options": "nosniff",
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    return apiError(404, "not_found", "Sin adjunto");
  }
});

/**
 * Subir/reemplazar el adjunto. Cuerpo crudo con su `content-type`, sin
 * multipart. Acepta imagen O video: primero se prueba como imagen (por
 * bytes, nunca por el content-type declarado); si no lo es, se asume video y
 * se comprime SIEMPRE server-side (`compressVideo`) al formato que WhatsApp
 * acepta — quien lo sube nunca necesita saber qué es un códec.
 */
export const PUT = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await findOwnEntry(session.organizationId, id);
  if (!entry) return apiError(404, "not_found", "Entrada no encontrada");
  if (entry.kind !== "qa") {
    return apiError(422, "unsupported", "Solo las entradas de pregunta/respuesta admiten adjunto");
  }

  let raw: Buffer;
  try {
    raw = await readBodyCapped(req, MAX_VIDEO_UPLOAD_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return apiError(413, "too_large", `El archivo no puede pasar de ${Math.round(MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024))} MB`);
    }
    throw err;
  }
  if (raw.byteLength === 0) {
    return apiError(422, "empty", "No llegó ningún archivo");
  }

  const imageMime = sniffImageMime(raw);
  if (imageMime) {
    if (raw.byteLength > MAX_CATALOG_IMAGE_BYTES) {
      return apiError(
        413,
        "too_large",
        `La imagen no puede pasar de ${Math.round(MAX_CATALOG_IMAGE_BYTES / (1024 * 1024))} MB`
      );
    }
    await saveMediaFile(session.organizationId, assetId(id), raw);
    const db = getDb();
    const updated = await db
      .update(schema.kbEntry)
      .set({ mediaMime: imageMime, updatedAt: new Date() })
      .where(
        scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id))
      )
      .returning();
    if (!updated[0]) return apiError(500, "internal", "No se pudo guardar");
    return Response.json({ entry: updated[0] });
  }

  if (raw.byteLength > MAX_VIDEO_UPLOAD_BYTES) {
    return apiError(
      413,
      "too_large",
      `El video no puede pasar de ${Math.round(MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024))} MB, ni antes de comprimirlo`
    );
  }

  let compressed: Buffer;
  try {
    compressed = await compressVideo(raw, MAX_VIDEO_BYTES);
  } catch (err) {
    const message =
      err instanceof VideoTranscodeError
        ? err.message
        : `Formato no reconocido. Usa ${IMAGE_MIMES.join(", ")} para imagen, o cualquier video.`;
    return apiError(422, "unsupported", message);
  }

  await saveMediaFile(session.organizationId, assetId(id), compressed);

  const db = getDb();
  const updated = await db
    .update(schema.kbEntry)
    .set({ mediaMime: "video/mp4", updatedAt: new Date() })
    .where(
      scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id))
    )
    .returning();
  if (!updated[0]) return apiError(500, "internal", "No se pudo guardar");
  return Response.json({ entry: updated[0] });
});

export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await findOwnEntry(session.organizationId, id);
  if (!entry) return apiError(404, "not_found", "Entrada no encontrada");

  const db = getDb();
  const updated = await db
    .update(schema.kbEntry)
    .set({ mediaMime: null, updatedAt: new Date() })
    .where(
      scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id))
    )
    .returning();
  await rm(mediaFilePath(session.organizationId, assetId(id)), { force: true }).catch(
    () => null
  );

  if (!updated[0]) return apiError(500, "internal", "No se pudo actualizar");
  return Response.json({ entry: updated[0] });
});
