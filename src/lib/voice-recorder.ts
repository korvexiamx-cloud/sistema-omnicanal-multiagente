/**
 * Grabar una nota de voz desde el navegador. Parte pura (elegir formato y nombre del archivo) para probarla sin
 * micrófono. Cada navegador graba en lo suyo: Chrome en WebM/Opus (WhatsApp no lo acepta: el servidor lo pasa a Ogg),
 * Firefox en Ogg/Opus y Safari en MP4/AAC (ambos sí los acepta WhatsApp tal cual).
 */

/** De mejor a peor para WhatsApp/Instagram/Messenger/Telegram. */
const RECORDER_MIME_PREFERENCE = [
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm",
] as const;

/** Tope de una nota de voz grabada (5 min: a 32 kbps pesa ~1.2 MB, muy por debajo del límite de 16 MB). */
export const MAX_RECORDING_SECONDS = 300;

/** El primer formato de la lista que el navegador sabe grabar; null si no sabe ninguno (o no hay MediaRecorder). */
export function pickRecorderMime(isSupported: (mime: string) => boolean): string | null {
  for (const m of RECORDER_MIME_PREFERENCE) {
    try {
      if (isSupported(m)) return m;
    } catch {
      /* navegador raro: se prueba el siguiente */
    }
  }
  return null;
}

/** Tipo sin parámetros: «audio/webm;codecs=opus» → «audio/webm». */
export function baseMime(mime: string): string {
  return (mime.split(";")[0] ?? "").trim().toLowerCase();
}

export function voiceFileName(mime: string, at: Date = new Date()): string {
  const base = baseMime(mime);
  const ext = base === "audio/ogg" ? "ogg" : base === "audio/mp4" ? "m4a" : base === "audio/webm" ? "webm" : "audio";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `nota-de-voz-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.${ext}`;
}

/** «0:07», «1:05». */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** ¿Es una grabación WebM, que WhatsApp no acepta y hay que pasar a Ogg/Opus? */
export function needsVoiceTranscode(mime: string): boolean {
  return /^(audio|video)\/webm$/.test(baseMime(mime));
}
