import { assertPublicHost } from "@/server/kb/extract";
import { MEDIA_LIMITS } from "@/server/whatsapp/media";

/**
 * Descarga un adjunto entrante de Instagram/Messenger. A diferencia de
 * WhatsApp (Graph, descarga on-demand por id) y Telegram (getFile + bot
 * token), Meta entrega estos adjuntos como una URL temporal ya firmada en el
 * propio payload del webhook — no hace falta autenticación para bajarla, solo
 * bajarla antes de que expire.
 *
 * Tolerante por diseño: cualquier fallo (URL vencida, red, tamaño excedido)
 * devuelve null y el mensaje se conserva igual, solo sin el binario.
 */
export async function downloadAttachmentUrl(
  url: string,
  kind: "image" | "video" | "audio" | "document" | "sticker"
): Promise<{ data: Buffer; mimeType: string | null } | null> {
  // Los stickers de Messenger traen png/gif (no el webp de 100 KB de WhatsApp): se aplica el tope de imagen.
  const maxBytes = MEDIA_LIMITS[kind === "sticker" ? "image" : kind].maxBytes;
  // Aunque el webhook va firmado, una URL hacia la red interna jamás se abre: solo https a un host público.
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    await assertPublicHost(u.hostname);
  } catch {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: "error" });
    if (!res.ok) return null;
    const contentLength = res.headers.get("content-length");
    if (contentLength && Number(contentLength) > maxBytes) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) return null;
    return { data: buf, mimeType: res.headers.get("content-type") };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
