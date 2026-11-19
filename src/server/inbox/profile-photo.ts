/**
 * Descarga la imagen de perfil que Meta/Telegram entregan como URL temporal.
 * Solo https hacia los CDN de Meta (una respuesta manipulada no puede mandar
 * al servidor a pedir direcciones internas), con tope de tamaño y de tiempo.
 * Devuelve null ante cualquier fallo: la foto es opcional, jamás bloquea nada.
 */
const META_CDN = /(^|\.)(fbcdn\.net|cdninstagram\.com|fbsbx\.com|facebook\.com|instagram\.com)$/i;
const MAX_BYTES = 5 * 1024 * 1024;

export async function downloadProfileImage(url: string): Promise<Buffer | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !META_CDN.test(parsed.hostname)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(parsed, { signal: controller.signal, redirect: "error" });
    if (!res.ok) return null;
    if (!(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
    const len = res.headers.get("content-length");
    if (len && Number(len) > MAX_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.byteLength > MAX_BYTES ? null : buf;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
