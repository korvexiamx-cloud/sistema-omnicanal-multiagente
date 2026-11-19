/**
 * Tarifas de LISTA en USD por millón de tokens (entrada, salida). Son una
 * referencia para estimar el gasto: pueden cambiar y no consideran descuentos
 * por caché. La cifra oficial es la de platform.openai.com/usage.
 */
const CHAT_PRICES: Record<string, { in: number; out: number }> = {
  "gpt-4o-mini": { in: 0.15, out: 0.6 },
  "gpt-4o": { in: 2.5, out: 10 },
  "gpt-4.1-mini": { in: 0.4, out: 1.6 },
  "gpt-4.1": { in: 2, out: 8 },
  "gpt-5-mini": { in: 0.25, out: 2 },
  "gpt-5": { in: 1.25, out: 10 },
  "o4-mini": { in: 1.1, out: 4.4 },
};

/** USD por millón de caracteres dictados. */
const TTS_PRICES: Record<string, number> = {
  "tts-1": 15,
  "tts-1-hd": 30,
  // Se cobra por tokens de audio (~$0.015/min); a ~1,000 caracteres por minuto hablado equivale a ≈ $15/M.
  "gpt-4o-mini-tts": 15,
};

/** USD por millón de bytes UTF-8 de texto en Fish Audio (mismo precio en todos sus modelos). */
const FISH_USD_PER_MILLION_BYTES = 15;

/** USD por minuto de audio transcrito. */
const STT_PRICES_PER_MIN: Record<string, number> = {
  "whisper-1": 0.006,
  "gpt-4o-transcribe": 0.006,
  "gpt-4o-mini-transcribe": 0.003,
};

/**
 * Segundos de audio estimados a partir del tamaño de una nota de voz (opus de WhatsApp ≈ 2 KB por segundo). Es una
 * aproximación: el proveedor cobra por duración y aquí solo tenemos los bytes.
 */
export function estimateAudioSeconds(byteLength: number): number {
  return Math.max(1, Math.round(byteLength / 2000));
}

function chatPrice(model: string) {
  // Acepta versiones con fecha: "gpt-4o-mini-2024-07-18" → "gpt-4o-mini".
  const key = Object.keys(CHAT_PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => model === k || model.startsWith(`${k}-`));
  return key ? CHAT_PRICES[key] : undefined;
}

/** Micro-USD estimados, o null si no hay tarifa conocida para el modelo. */
export function estimateCostMicroUsd(u: {
  kind: "chat" | "stt" | "tts";
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  chars?: number;
  /** Bytes UTF-8 del texto dictado (Fish Audio cobra por bytes, no por caracteres). */
  bytes?: number;
  /** Segundos de audio transcrito (stt). */
  seconds?: number;
  provider?: string;
}): number | null {
  if (u.kind === "chat") {
    const p = chatPrice(u.model);
    if (!p) return null;
    // $/M tokens == micro-USD por token.
    return Math.round((u.inputTokens ?? 0) * p.in + (u.outputTokens ?? 0) * p.out);
  }
  if (u.kind === "tts") {
    if (u.provider === "fish") {
      return Math.round((u.bytes ?? u.chars ?? 0) * FISH_USD_PER_MILLION_BYTES);
    }
    const p = TTS_PRICES[u.model];
    return p === undefined ? null : Math.round((u.chars ?? 0) * p);
  }
  if (u.kind === "stt") {
    const perMin = STT_PRICES_PER_MIN[u.model];
    if (perMin === undefined || u.seconds === undefined) return null;
    // USD/min → micro-USD por segundo = perMin * 1e6 / 60.
    return Math.round((u.seconds * perMin * 1e6) / 60);
  }
  return null;
}
