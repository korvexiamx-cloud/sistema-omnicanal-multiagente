import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";

/**
 * Token firmado para exponer UN adjunto de audio en una URL pública sin
 * sesión, por un tiempo corto — lo que Instagram/Messenger necesitan para
 * poder mandar una nota de voz saliente (a diferencia de WhatsApp, esas
 * plataformas no aceptan el binario subido directo: exigen que `payload.url`
 * sea alcanzable por sus propios servidores).
 *
 * Nunca reutiliza `ENCRYPTION_KEY` para cifrar — solo como secreto de firma
 * HMAC, un uso distinto y sin exponer el contenido cifrado.
 */

const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutos: alcanza a Meta para fetchear una vez

function secret(): Buffer {
  return Buffer.from(getEnv().ENCRYPTION_KEY, "base64");
}

export function signVoiceMediaToken(
  assetId: string,
  ttlMs: number = DEFAULT_TTL_MS
): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + ttlMs;
  const mac = createHmac("sha256", secret())
    .update(`${assetId}.${expiresAt}`)
    .digest("hex");
  return { token: `${expiresAt}.${mac}`, expiresAt };
}

/** Verifica el token de un asset; `false` si expiró, no cuadra o está corrupto. */
export function verifyVoiceMediaToken(assetId: string, token: string): boolean {
  const [expiresAtStr, mac] = token.split(".");
  if (!expiresAtStr || !mac) return false;
  const expiresAt = Number(expiresAtStr);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;

  const expected = createHmac("sha256", secret())
    .update(`${assetId}.${expiresAt}`)
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(mac, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
