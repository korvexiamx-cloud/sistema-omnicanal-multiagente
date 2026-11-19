/**
 * Cómo se sirve un adjunto que MANDÓ UN TERCERO (cliente por WhatsApp, Telegram, Instagram…). El tipo que declara el
 * remitente no es de fiar: un `.html` o `.svg` servido «inline» desde el mismo origen del CRM ejecutaría su JS con la
 * sesión de quien lo abra. Solo se muestran en línea los tipos que el navegador no ejecuta; todo lo demás se descarga
 * como binario opaco. Módulo puro (sin BD) para probarlo.
 */

const INLINE_EXACT = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
  "video/3gpp",
  "video/quicktime",
  "application/pdf",
]);

/** `audio/ogg; codecs=opus` → `audio/ogg`. */
function baseType(mime: string | null | undefined): string {
  return (mime ?? "").split(";")[0]!.trim().toLowerCase();
}

export function isInlineSafeMime(mime: string | null | undefined): boolean {
  const t = baseType(mime);
  if (!t) return false;
  return INLINE_EXACT.has(t) || /^audio\/[a-z0-9.+-]+$/.test(t);
}

/** Cabeceras de seguridad y de tipo para servir el binario de un adjunto entrante. */
export function safeMediaHeaders(mime: string | null | undefined, fileName?: string | null): Record<string, string> {
  const safe = isInlineSafeMime(mime);
  const name = fileName ? fileName.replace(/[^\w. -]/g, "_") : null;
  return {
    "content-type": safe ? (mime as string) : "application/octet-stream",
    "x-content-type-options": "nosniff",
    // Aunque algo se abriera en una pestaña, sin scripts ni origen propio.
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    "content-disposition": `${safe ? "inline" : "attachment"}${name ? `; filename="${name}"` : ""}`,
  };
}
