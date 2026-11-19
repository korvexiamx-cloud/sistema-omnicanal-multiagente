import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { newId } from "@/lib/db/ids";
import { getEnv } from "@/lib/env";
import { CHAT_MAX_FILES, type ChatAttachment } from "@/lib/team-chat";

/**
 * Archivos e imágenes del chat de equipo. Viven en el volumen propio
 * (`MEDIA_DIR/<org>/team-chat/<mensaje>/<archivo>`, constitución II: sin S3).
 * Las imágenes se validan por su contenido (no por el nombre) y se reducen; el
 * resto solo entra si es de un tipo de la lista y se sirve SIEMPRE como
 * descarga (nunca se interpreta en el navegador).
 */

const CHAT_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const CHAT_FILE_MAX_BYTES = 10 * 1024 * 1024;
const CHAT_VIDEO_MAX_BYTES = 25 * 1024 * 1024;

/** Videos permitidos. Se comprueba la firma del archivo (no solo el nombre) y se sirven con su tipo real. */
const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

function looksLikeVideo(bytes: Buffer, type: string): boolean {
  if (type === "video/webm") return bytes.length > 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  // mp4 / mov: la caja «ftyp» empieza en el byte 4.
  return bytes.length > 12 && bytes.subarray(4, 8).toString("latin1") === "ftyp";
}
const IMAGE_SIDE = 1600;
const MAX_INPUT_PIXELS = 25_000_000;

/** Tipos de documento permitidos → extensiones que los acompañan. */
const FILE_TYPES: Record<string, string[]> = {
  "application/pdf": ["pdf"],
  "text/plain": ["txt"],
  "text/csv": ["csv"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ["pptx"],
  "application/msword": ["doc"],
  "application/vnd.ms-excel": ["xls"],
};

export class ChatFileError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

/** Nombre mostrable: sin rutas ni caracteres de control, acotado. */
export function safeFileName(name: string): string {
  const base = name.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120);
  return base || "archivo";
}

type Incoming = { name: string; type: string; bytes: Buffer };

type Processed = { attachment: Omit<ChatAttachment, "url">; data: Buffer };

async function processOne(f: Incoming): Promise<Processed> {
  const name = safeFileName(f.name);
  if (f.bytes.byteLength === 0) throw new ChatFileError(422, `«${name}» está vacío.`);
  const id = newId("mediaAsset");
  if (/^image\//.test(f.type)) {
    if (f.bytes.byteLength > CHAT_IMAGE_MAX_BYTES) throw new ChatFileError(413, `«${name}» pesa más de 8 MB.`);
    try {
      const meta = await sharp(f.bytes, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
      if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
        throw new ChatFileError(422, `«${name}»: sube una imagen JPG, PNG o WebP.`);
      }
      const data = await sharp(f.bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
        .rotate()
        .resize(IMAGE_SIDE, IMAGE_SIDE, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      return { attachment: { id, name, mime: "image/webp", size: data.byteLength, kind: "image" }, data };
    } catch (err) {
      if (err instanceof ChatFileError) throw err;
      throw new ChatFileError(422, `«${name}» no es una imagen válida.`);
    }
  }
  if (VIDEO_TYPES.has(f.type)) {
    if (f.bytes.byteLength > CHAT_VIDEO_MAX_BYTES) throw new ChatFileError(413, `«${name}» pesa más de 25 MB.`);
    if (!looksLikeVideo(f.bytes, f.type)) throw new ChatFileError(422, `«${name}» no es un video válido (MP4, WebM o MOV).`);
    return { attachment: { id, name, mime: f.type, size: f.bytes.byteLength, kind: "video" }, data: f.bytes };
  }
  const exts = FILE_TYPES[f.type];
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!exts || !exts.includes(ext)) {
    throw new ChatFileError(422, `«${name}»: tipo de archivo no permitido (PDF, Word, Excel, PowerPoint, TXT, CSV, imágenes o videos).`);
  }
  if (f.bytes.byteLength > CHAT_FILE_MAX_BYTES) throw new ChatFileError(413, `«${name}» pesa más de 10 MB.`);
  return { attachment: { id, name, mime: f.type, size: f.bytes.byteLength, kind: "file" }, data: f.bytes };
}

/** Valida y reduce TODO antes de escribir nada (un archivo malo no deja a medias a los demás). */
export async function processAttachments(files: Incoming[]): Promise<Processed[]> {
  if (files.length > CHAT_MAX_FILES) throw new ChatFileError(422, `Máximo ${CHAT_MAX_FILES} archivos por mensaje.`);
  const out: Processed[] = [];
  for (const f of files) out.push(await processOne(f));
  return out;
}

function fileDir(organizationId: string, messageId: string): string {
  return path.join(getEnv().MEDIA_DIR, organizationId, "team-chat", path.basename(messageId));
}

export async function saveAttachments(organizationId: string, messageId: string, processed: Processed[]): Promise<void> {
  if (processed.length === 0) return;
  const dir = fileDir(organizationId, messageId);
  await mkdir(dir, { recursive: true });
  for (const p of processed) await writeFile(path.join(dir, path.basename(p.attachment.id)), p.data);
}

export async function readAttachment(organizationId: string, messageId: string, fileId: string): Promise<Buffer | null> {
  try {
    return await readFile(path.join(fileDir(organizationId, messageId), path.basename(fileId)));
  } catch {
    return null;
  }
}
