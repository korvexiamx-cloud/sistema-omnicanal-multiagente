import { rm } from "node:fs/promises";
import { assertPublicHost } from "@/server/kb/extract";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { MAX_CATALOG_IMAGE_BYTES, sniffImageMime } from "@/lib/image";
import { MAX_VIDEO_BYTES, MAX_VIDEO_UPLOAD_BYTES, sniffVideoMime } from "@/lib/video";
import { compressVideo, VideoTranscodeError } from "@/server/media/video-transcode";
import { BodyTooLargeError, readBodyCapped } from "@/lib/read-body";
import { mediaFilePath, saveMediaFile } from "@/server/whatsapp/media";

/**
 * Multimedia del catálogo: varias imágenes y videos por artículo, con orden.
 * Reutiliza el almacenamiento de siempre (`MEDIA_DIR`) y las mismas reglas de
 * validación por BYTES (jamás por el `content-type` que declara el cliente) y
 * de compresión de video que ya usaban la foto y el video únicos.
 *
 * `catalog_item.image_mime` / `video_mime` se mantienen como reflejo de la
 * PRIMERA imagen y el PRIMER video: los leen la ficha del artículo, el prompt
 * del agente (el `[id:...]` que le permite citar el archivo) y el envío.
 */

const MAX_MEDIA_PER_ITEM = 12;
/** Tope de una descarga por enlace: más chico que el de una subida directa. */
const MAX_LINK_VIDEO_BYTES = 60 * 1024 * 1024;

export type MediaRow = typeof schema.catalogItemMedia.$inferSelect;
type MediaKind = MediaRow["kind"];

export class MediaError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

const m = schema.catalogItemMedia;

/** Cuerpo de una subida con tope en streaming (nunca se carga entero en memoria si pasa del límite). */
export async function readUploadBody(
  req: Pick<Request, "headers" | "body">,
  maxBytes: number = MAX_VIDEO_UPLOAD_BYTES
): Promise<Buffer> {
  try {
    return await readBodyCapped(req, maxBytes);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      throw new MediaError(413, "too_large", `El archivo no puede pasar de ${Math.round(maxBytes / (1024 * 1024))} MB`);
    }
    throw err;
  }
}

export async function listMedia(organizationId: string, itemId: string): Promise<MediaRow[]> {
  return getDb()
    .select()
    .from(m)
    .where(scoped(m.organizationId, organizationId, eq(m.catalogItemId, itemId)))
    .orderBy(asc(m.position), asc(m.createdAt));
}

/** Todas las filas de multimedia de la organización, agrupadas por artículo (para el agente). */
export async function listMediaByItem(organizationId: string): Promise<Map<string, MediaRow[]>> {
  const rows = await getDb()
    .select()
    .from(m)
    .where(scoped(m.organizationId, organizationId))
    .orderBy(asc(m.position), asc(m.createdAt));
  const out = new Map<string, MediaRow[]>();
  for (const r of rows) out.set(r.catalogItemId, [...(out.get(r.catalogItemId) ?? []), r]);
  return out;
}

/** Deja `image_mime`/`video_mime` del artículo apuntando a la primera imagen/video. */
async function refreshItemFlags(organizationId: string, itemId: string): Promise<void> {
  const rows = await listMedia(organizationId, itemId);
  const image = rows.find((r) => r.kind === "image");
  const video = rows.find((r) => r.kind === "video");
  await getDb()
    .update(schema.catalogItem)
    .set({ imageMime: image?.mime ?? null, videoMime: video?.mime ?? null, updatedAt: new Date() })
    .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, itemId)));
}

export async function itemExists(organizationId: string, itemId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.catalogItem.id })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, itemId)))
    .limit(1);
  return rows.length > 0;
}

/**
 * Bytes → archivo listo para guardar. El tipo sale de los BYTES; los videos se
 * comprimen SIEMPRE al formato que acepta WhatsApp (quien sube nunca necesita
 * saber qué es un códec).
 */
export async function prepareMedia(
  bytes: Buffer,
  limits: { maxVideoBytes?: number } = {}
): Promise<{ kind: MediaKind; mime: string; data: Buffer }> {
  if (bytes.byteLength === 0) throw new MediaError(422, "empty", "No llegó ningún archivo");
  const image = sniffImageMime(bytes);
  if (image) {
    if (bytes.byteLength > MAX_CATALOG_IMAGE_BYTES) {
      throw new MediaError(413, "too_large", `La imagen no puede pasar de ${Math.round(MAX_CATALOG_IMAGE_BYTES / (1024 * 1024))} MB`);
    }
    return { kind: "image", mime: image, data: bytes };
  }
  if (sniffVideoMime(bytes) || looksLikeVideo(bytes)) {
    const max = limits.maxVideoBytes ?? MAX_VIDEO_UPLOAD_BYTES;
    if (bytes.byteLength > max) {
      throw new MediaError(413, "too_large", `El video no puede pasar de ${Math.round(max / (1024 * 1024))} MB, ni antes de comprimirlo`);
    }
    try {
      return { kind: "video", mime: "video/mp4", data: await compressVideo(bytes, MAX_VIDEO_BYTES) };
    } catch (err) {
      throw new MediaError(
        422,
        "unsupported",
        err instanceof VideoTranscodeError ? err.message : "No se pudo procesar el video: revisa que sea un archivo de video válido"
      );
    }
  }
  throw new MediaError(422, "unsupported", "Formato no reconocido. Sube una imagen (PNG, JPEG, WebP) o un video.");
}

/** Contenedores de video que no son «ftyp» (webm/mkv, avi): se pasan a compresión, que los valida. */
function looksLikeVideo(b: Uint8Array): boolean {
  const ascii = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  return (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) || (ascii(0, "RIFF") && ascii(8, "AVI "));
}

export async function addMedia(
  organizationId: string,
  itemId: string,
  file: { kind: MediaKind; mime: string; data: Buffer },
  origin: { source: "upload" | "link"; sourceUrl?: string } = { source: "upload" },
  /** Archivos que se van a quitar justo después (reemplazo): no cuentan para el tope. */
  opts: { replacing?: number } = {}
): Promise<MediaRow> {
  const id = newId("catalogMedia");
  const assetId = `catalog-media-${id}`;
  await saveMediaFile(organizationId, assetId, file.data);
  try {
    // El tope se revisa DENTRO de una transacción que bloquea la fila del artículo: dos subidas a la vez
    // se turnan y ninguna se cuela por encima de MAX_MEDIA_PER_ITEM.
    const row = await getDb().transaction(async (tx) => {
      await tx
        .select({ id: schema.catalogItem.id })
        .from(schema.catalogItem)
        .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, itemId)))
        .for("update");
      const current = await tx
        .select({ position: m.position })
        .from(m)
        .where(scoped(m.organizationId, organizationId, eq(m.catalogItemId, itemId)));
      if (current.length - (opts.replacing ?? 0) >= MAX_MEDIA_PER_ITEM) {
        throw new MediaError(422, "limit", `Un artículo admite hasta ${MAX_MEDIA_PER_ITEM} archivos. Quita alguno para agregar otro.`);
      }
      const [inserted] = await tx
        .insert(m)
        .values({
          id,
          organizationId,
          catalogItemId: itemId,
          kind: file.kind,
          mime: file.mime,
          assetId,
          source: origin.source,
          sourceUrl: origin.sourceUrl ?? null,
          position: current.length === 0 ? 0 : Math.max(...current.map((r) => r.position)) + 1,
        })
        .returning();
      return inserted!;
    });
    await refreshItemFlags(organizationId, itemId);
    return row;
  } catch (err) {
    await rm(mediaFilePath(organizationId, assetId), { force: true }).catch(() => null);
    throw err;
  }
}

/**
 * Reemplaza TODOS los archivos de un tipo por uno nuevo: primero se agrega el nuevo y SOLO si eso salió bien se
 * quitan los viejos (antes se borraba primero y, si el alta fallaba, el artículo se quedaba sin foto).
 */
export async function replaceMediaOfKind(
  organizationId: string,
  itemId: string,
  file: { kind: MediaKind; mime: string; data: Buffer }
): Promise<MediaRow> {
  const old = (await listMedia(organizationId, itemId)).filter((r) => r.kind === file.kind);
  const row = await addMedia(organizationId, itemId, file, { source: "upload" }, { replacing: old.length });
  for (const r of old) await removeMedia(organizationId, itemId, r.id);
  return row;
}

export async function removeMedia(organizationId: string, itemId: string, mediaId: string): Promise<boolean> {
  const rows = await getDb()
    .delete(m)
    .where(scoped(m.organizationId, organizationId, eq(m.catalogItemId, itemId), eq(m.id, mediaId)))
    .returning();
  const row = rows[0];
  if (!row) return false;
  // Primero la fila, después el archivo: si falla el borrado queda un huérfano inofensivo.
  const stillUsed = await getDb()
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.organizationId, organizationId), eq(m.assetId, row.assetId)))
    .limit(1);
  if (stillUsed.length === 0) await rm(mediaFilePath(organizationId, row.assetId), { force: true }).catch(() => null);
  await refreshItemFlags(organizationId, itemId);
  return true;
}

/** Quita todo lo de un tipo (la foto o el video «únicos» de la API anterior). */
export async function removeAllOfKind(organizationId: string, itemId: string, kind: MediaKind): Promise<void> {
  for (const r of (await listMedia(organizationId, itemId)).filter((x) => x.kind === kind)) {
    await removeMedia(organizationId, itemId, r.id);
  }
}

/** Nuevo orden: `ids` debe ser exactamente el conjunto actual, sin repetir ni omitir. */
export async function reorderMedia(organizationId: string, itemId: string, ids: string[]): Promise<void> {
  const current = await listMedia(organizationId, itemId);
  const same = ids.length === current.length && new Set(ids).size === ids.length && current.every((r) => ids.includes(r.id));
  if (!same) throw new MediaError(422, "invalid_order", "El orden no coincide con los archivos del artículo. Recarga e intenta de nuevo.");
  await getDb().transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.update(m).set({ position: i }).where(and(eq(m.id, id), eq(m.catalogItemId, itemId)));
    }
  });
  await refreshItemFlags(organizationId, itemId);
}

/* ───────────────────────── Descarga por enlace ───────────────────────── */

/** https hacia un servidor PÚBLICO: el enlace lo escribe una persona, y el servidor no debe poder usarse para ver la red interna. */
async function assertPublicHttps(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new MediaError(422, "invalid_url", "El enlace no es válido.");
  }
  if (url.protocol !== "https:") throw new MediaError(422, "invalid_url", "El enlace debe empezar con https://");
  try {
    await assertPublicHost(url.hostname.replace(/^\[|\]$/g, ""));
  } catch {
    throw new MediaError(422, "invalid_url", "No se pudo abrir ese enlace (no es público o no existe).");
  }
  return url;
}

/** Descarga la imagen o el video al que apunta un enlace directo. Sigue hasta 3 redirecciones, revalidando cada una. */
export async function downloadFromLink(raw: string): Promise<Buffer> {
  let url = await assertPublicHttps(raw);
  for (let hop = 0; hop < 4; hop++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30_000);
    try {
      const res = await fetch(url, { signal: ctl.signal, redirect: "manual" });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        if (!next) break;
        url = await assertPublicHttps(new URL(next, url).toString());
        continue;
      }
      if (!res.ok) throw new MediaError(422, "link_failed", `El enlace respondió ${res.status}. Revisa que apunte directo a la imagen o al video.`);
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > MAX_LINK_VIDEO_BYTES) throw new MediaError(413, "too_large", "El archivo del enlace es demasiado grande. Descárgalo y súbelo.");
      // En streaming: sin Content-Length (o con uno falso) se corta al pasar el tope, sin cargar todo.
      try {
        return await readBodyCapped(res, MAX_LINK_VIDEO_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          throw new MediaError(413, "too_large", "El archivo del enlace es demasiado grande. Descárgalo y súbelo.");
        }
        throw err;
      }
    } catch (err) {
      if (err instanceof MediaError) throw err;
      throw new MediaError(422, "link_failed", "No se pudo descargar ese enlace. Debe apuntar directo a una imagen o a un video.");
    } finally {
      clearTimeout(timer);
    }
  }
  throw new MediaError(422, "link_failed", "El enlace redirige demasiadas veces.");
}

