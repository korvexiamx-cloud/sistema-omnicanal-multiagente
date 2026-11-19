/**
 * Videos de catálogo/KB: mismo criterio que `lib/image.ts` — el tipo sale de
 * los BYTES, nunca del `content-type` declarado por el cliente. Mismos
 * formatos y mismo tope que ya acepta el envío saliente de WhatsApp
 * (`MEDIA_LIMITS.video` en `server/whatsapp/media.ts`): subir algo que la
 * Cloud API luego rechazaría no sirve de nada.
 */

type VideoMime = "video/mp4" | "video/3gpp";

/** 16 MB — tope de video saliente de la Cloud API (mismo que `MEDIA_LIMITS.video`). */
export const MAX_VIDEO_BYTES = 16 * 1024 * 1024;

/**
 * Tope del archivo ORIGINAL antes de comprimir — generoso a propósito: es lo
 * que graba un celular sin editar, no lo que va a WhatsApp. Se comprime
 * siempre a `MAX_VIDEO_BYTES` server-side (`compressVideo`); esto solo evita
 * que alguien suba un archivo absurdo (una película entera) y tumbe al
 * servidor procesándolo.
 */
export const MAX_VIDEO_UPLOAD_BYTES = 250 * 1024 * 1024;

export function sniffVideoMime(bytes: Uint8Array): VideoMime | null {
  // ISO base media (mp4/3gpp): tamaño de caja de 4 bytes + "ftyp" en el
  // offset 4, seguido del "major brand" de 4 bytes que distingue mp4 de 3gp.
  const ascii = (i: number, s: string) =>
    [...s].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  if (!ascii(4, "ftyp")) return null;
  const brand = String.fromCharCode(
    bytes[8] ?? 0,
    bytes[9] ?? 0,
    bytes[10] ?? 0,
    bytes[11] ?? 0
  );
  if (brand.startsWith("3g")) return "video/3gpp";
  // isom, mp42, mp41, avc1, M4V, etc. — todo lo demás con caja ftyp válida
  // se trata como mp4, igual que hace WhatsApp con sus propios videos.
  return "video/mp4";
}
