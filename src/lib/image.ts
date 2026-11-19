/**
 * 018 — Fotos de catálogo: mismo criterio que `lib/favicon.ts` (sniffFaviconMime),
 * pero sin SVG/ICO — una foto de producto no necesita ejecutar nada ni ser un
 * icono, y admitir menos formatos es menos superficie que vigilar.
 *
 * El tipo sale de los BYTES, nunca del `content-type` que declara el cliente:
 * decir `image/png` y subir otra cosa es la forma clásica de colar un archivo
 * donde se espera una imagen.
 */

export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
type ImageMime = (typeof IMAGE_MIMES)[number];

/** 5 MB — el mismo tope que ya usa el envío de imágenes por WhatsApp (008). */
export const MAX_CATALOG_IMAGE_BYTES = 5 * 1024 * 1024;

export function sniffImageMime(bytes: Uint8Array): ImageMime | null {
  const at = (i: number) => bytes[i];

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 &&
    at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  // WEBP: "RIFF" .... "WEBP"
  const ascii = (i: number, s: string) =>
    [...s].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";

  return null;
}
