import { z } from "zod";

/**
 * Adjuntos de un mensaje fijo del negocio o de una respuesta del Conocimiento: lo que el agente manda ADEMÁS del
 * texto cuando usa esa entrada. Cinco tipos:
 *  - file: imagen, video, audio o documento subido por el negocio (vive en MEDIA_DIR como `cmf-<id>`);
 *  - link: un enlace (va como línea de texto);
 *  - catalog: un artículo del Catálogo (su ficha con precio + fotos/video);
 *  - profile: la tarjeta de una persona del equipo (solo lo que su perfil deja público);
 *  - location: un lugar dado de alta (ficha con su mapa).
 * Módulo puro: lo usan la API, la pantalla, el prompt y la entrega.
 */

export const MAX_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_FILE_BYTES = 16 * 1024 * 1024;

export const ATTACHMENT_FILE_PREFIX = "cmf-";

const attachmentSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("file"),
    /** Id del archivo guardado (`cmf-…`). */
    assetId: z.string().regex(/^cmf-[\w-]{6,40}$/),
    mime: z.string().min(3).max(100),
    name: z.string().trim().min(1).max(120),
  }),
  z.object({
    type: z.literal("link"),
    url: z
      .string()
      .trim()
      .max(2000)
      .url()
      .refine((u) => /^https?:\/\//i.test(u), "Solo enlaces http(s)"),
    label: z.string().trim().max(80).optional(),
  }),
  z.object({ type: z.literal("catalog"), id: z.string().min(1).max(64) }),
  z.object({ type: z.literal("profile"), id: z.string().min(1).max(64) }),
  z.object({ type: z.literal("location"), id: z.string().min(1).max(64) }),
]);
export type Attachment = z.infer<typeof attachmentSchema>;

export const attachmentsSchema = z.array(attachmentSchema).max(MAX_ATTACHMENTS);

/** Lee lo guardado; un valor roto da lista vacía (jamás tumba una pantalla ni un turno). */
export function parseAttachments(raw: unknown): Attachment[] {
  if (!Array.isArray(raw)) return [];
  const out: Attachment[] = [];
  for (const item of raw) {
    const r = attachmentSchema.safeParse(item);
    if (r.success) out.push(r.data);
    if (out.length >= MAX_ATTACHMENTS) break;
  }
  return out;
}

type AttachmentFileKind = "image" | "video" | "audio" | "document";

/** Tipo de un archivo por su MIME; null = no se acepta. */
export function fileKindOf(mime: string): AttachmentFileKind | null {
  const m = mime.toLowerCase().split(";")[0]!.trim();
  if (["image/jpeg", "image/png", "image/webp"].includes(m)) return "image";
  if (["video/mp4", "video/3gpp", "video/quicktime"].includes(m)) return "video";
  if (["audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr", "audio/x-m4a", "audio/webm"].includes(m)) return "audio";
  if (m === "application/pdf") return "document";
  return null;
}

/** Texto corto para listar un adjunto en pantalla (sin resolver nombres de artículos/personas). */
export function attachmentKindLabel(a: Attachment): string {
  switch (a.type) {
    case "file": {
      const k = fileKindOf(a.mime);
      return k === "image" ? "Imagen" : k === "video" ? "Video" : k === "audio" ? "Audio" : "Documento";
    }
    case "link":
      return "Enlace";
    case "catalog":
      return "Producto / servicio";
    case "profile":
      return "Perfil";
    case "location":
      return "Ubicación";
  }
}

/**
 * Tipo REAL de un archivo por sus bytes (nunca el `content-type` que declara el cliente). null = no se acepta.
 * Imágenes PNG/JPEG/WebP, videos MP4/3GPP, audios OGG/MP3/M4A/AMR y PDF.
 */
export function sniffAttachmentMime(bytes: Uint8Array): string | null {
  const ascii = (i: number, s: string) => [...s].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && ascii(1, "PNG")) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (ascii(0, "%PDF")) return "application/pdf";
  if (ascii(0, "OggS")) return "audio/ogg";
  if (ascii(0, "#!AMR")) return "audio/amr";
  if (ascii(0, "ID3") || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)) return "audio/mpeg";
  if (ascii(4, "ftyp")) {
    const brand = String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0);
    if (brand.startsWith("M4A") || brand.startsWith("M4B")) return "audio/mp4";
    if (brand.startsWith("3g")) return "video/3gpp";
    return "video/mp4";
  }
  return null;
}
