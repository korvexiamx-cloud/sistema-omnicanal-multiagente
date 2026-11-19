import { toSpokenText } from "@/lib/ai/speech-text";
import { FISH_MODELS } from "@/lib/fish-models";
import { recordAiUsage } from "@/server/ai/usage";
import type { SynthesizeResult } from "@/lib/ai/speech";

/**
 * Voz con Fish Audio (https://fish.audio) — alternativa a OpenAI para HABLAR (TTS). Cada negocio trae su propia API key
 * y la voz que quiere (`reference_id`, el ID de una voz de su biblioteca). Transcribir los audios del cliente (STT) sigue
 * siendo de OpenAI: Fish Audio solo pone la voz de las respuestas.
 *
 * Contrato (docs.fish.audio): POST /v1/tts, `Authorization: Bearer`, encabezado opcional `model`, cuerpo JSON con `text`,
 * `reference_id` y `format`. Pedimos `opus` (mono, 48 kHz): es el formato de nota de voz de WhatsApp.
 */
const FISH_BASE_URL = "https://api.fish.audio";

/** Modelos de voz de Fish Audio; el primero es el que usa Fish si no se manda ninguno. */
export const FISH_TTS_MODELS = FISH_MODELS;
export const DEFAULT_FISH_MODEL: (typeof FISH_TTS_MODELS)[number] = "s2.1-pro";

export async function synthesizeWithFish(input: {
  text: string;
  apiKey: string;
  /** ID de la voz (`reference_id`) elegida por el negocio. */
  voiceId: string;
  /** Modelo; sin él, el predeterminado. */
  model?: string | null;
  organizationId?: string;
  /** Solo para pruebas. */
  fetchImpl?: typeof fetch;
}): Promise<SynthesizeResult> {
  const key = input.apiKey.trim();
  const voiceId = input.voiceId.trim();
  if (!key) return { ok: false, detail: "sin API key de Fish Audio" };
  if (!voiceId) return { ok: false, detail: "falta el ID de la voz de Fish Audio" };

  const spoken = toSpokenText(input.text);
  const model = input.model?.trim() || DEFAULT_FISH_MODEL;
  try {
    const res = await (input.fetchImpl ?? fetch)(`${FISH_BASE_URL}/v1/tts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        model,
      },
      body: JSON.stringify({ text: spoken, reference_id: voiceId, format: "opus", latency: "normal" }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { ok: false, detail: fishErrorDetail(res.status, errText) };
    }
    const data = Buffer.from(await res.arrayBuffer());
    if (data.byteLength === 0) return { ok: false, detail: "Fish Audio devolvió un audio vacío" };
    if (input.organizationId) {
      void recordAiUsage({
        organizationId: input.organizationId,
        kind: "tts",
        provider: "fish",
        model,
        chars: spoken.length,
        bytes: Buffer.byteLength(spoken, "utf8"),
      });
    }
    // Mismo tipo que la voz de OpenAI en formato opus: nota de voz válida en WhatsApp.
    return { ok: true, data, mimeType: "audio/opus" };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

/** Un mensaje entendible para los errores comunes (key mala, sin saldo, voz inexistente, servicio caído). */
export function fishErrorDetail(status: number, body: string): string {
  const reason = (() => {
    try {
      const j = JSON.parse(body) as { message?: string };
      return j.message?.trim() || "";
    } catch {
      return body.slice(0, 200);
    }
  })();
  const base =
    status === 401
      ? "la API key de Fish Audio no es válida"
      : status === 402
        ? "la cuenta de Fish Audio no tiene saldo"
        : status === 404
          ? "no se encontró esa voz en Fish Audio (revisa el ID)"
          : status === 422
            ? "Fish Audio no aceptó la solicitud (revisa el ID de la voz y el modelo)"
            : status === 503
              ? "Fish Audio no está disponible en este momento"
              : `Fish Audio respondió ${status}`;
  return reason ? `${base}: ${reason}` : base;
}
