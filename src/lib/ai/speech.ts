import { getEnv, isAudioConfigured } from "@/lib/env";
import { toSpokenText } from "@/lib/ai/speech-text";
import { estimateAudioSeconds } from "@/lib/ai/pricing";
import { recordAiUsage } from "@/server/ai/usage";

/**
 * Voz (STT/TTS) — frontera independiente del proveedor de chat: Anthropic no
 * ofrece transcripción ni síntesis propias, así que esto SIEMPRE habla con la
 * API de OpenAI (`AUDIO_API_KEY`), sin importar qué modelo conteste al
 * cliente. Sin la key, ambas funciones devuelven `null` — el mensaje de
 * audio se guarda igual, solo sin transcripción ni respuesta hablada.
 */

const OPENAI_AUDIO_BASE_URL = "https://api.openai.com";

type TranscribeResult =
  | { ok: true; text: string }
  /** `retryable`: fallo pasajero del proveedor (límite, caída, red); una nota vacía o sin key NO se reintenta. */
  | { ok: false; detail: string; retryable?: boolean };

/** Transcribe un audio entrante (nota de voz de WhatsApp) a texto. */
export async function transcribeAudio(
  data: Buffer,
  mimeType: string,
  /** Key de la organización; sin ella se usa la de la instancia. */
  apiKey?: string,
  /** Para contar el consumo del mes; sin ella no se registra. */
  organizationId?: string
): Promise<TranscribeResult> {
  const key = apiKey ?? (isAudioConfigured() ? getEnv().AUDIO_API_KEY : undefined);
  if (!key) {
    return { ok: false, detail: "sin API key de audio" };
  }
  const env = getEnv();
  const form = new FormData();
  form.set("model", env.AUDIO_STT_MODEL);
  const ext = extensionFor(mimeType);
  form.set("file", new Blob([new Uint8Array(data)], { type: mimeType }), `audio.${ext}`);

  try {
    const res = await fetch(`${OPENAI_AUDIO_BASE_URL}/v1/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      // Un audio largo tarda en transcribirse, pero no indefinidamente: sin tope el turno entero quedaba colgado.
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        detail: `proveedor de voz respondió ${res.status}: ${text.slice(0, 300)}`,
        retryable: res.status === 408 || res.status === 429 || res.status >= 500,
      };
    }
    const json = (await res.json()) as { text?: string };
    if (!json.text?.trim()) {
      return { ok: false, detail: "transcripción vacía" };
    }
    if (organizationId) {
      void recordAiUsage({ organizationId, kind: "stt", provider: "openai",
        model: env.AUDIO_STT_MODEL,
        seconds: estimateAudioSeconds(data.byteLength),
      });
    }
    return { ok: true, text: json.text.trim() };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err), retryable: true };
  }
}

export type SynthesizeResult =
  | { ok: true; data: Buffer; mimeType: string }
  | { ok: false; detail: string };

/** Genera un audio (nota de voz) a partir de texto — respuesta hablada del agente. */
export async function synthesizeSpeech(
  text: string,
  apiKey?: string,
  /** Modelo/voz elegidos por la organización (Ajustes → IA); sin ellos, los de la instancia. */
  model?: string | null,
  voice?: string | null,
  organizationId?: string
): Promise<SynthesizeResult> {
  const key = apiKey ?? (isAudioConfigured() ? getEnv().AUDIO_API_KEY : undefined);
  if (!key) {
    return { ok: false, detail: "sin API key de audio" };
  }
  const env = getEnv();
  try {
    const res = await fetch(`${OPENAI_AUDIO_BASE_URL}/v1/audio/speech`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: model?.trim() || env.AUDIO_TTS_MODEL,
        voice: voice?.trim() || env.AUDIO_TTS_VOICE,
        // El mensaje escrito no cambia; solo lo que se dicta ($, emojis, URL…).
        input: toSpokenText(text),
        // "opus" cae dentro de audio/(...|opus) — nota de voz válida en WhatsApp.
        response_format: "opus",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { ok: false, detail: `proveedor de voz respondió ${res.status}: ${errText.slice(0, 300)}` };
    }
    const spoken = toSpokenText(text);
    if (organizationId) {
      void recordAiUsage({
        organizationId,
        kind: "tts",
        provider: "openai",
        model: model?.trim() || env.AUDIO_TTS_MODEL,
        chars: spoken.length,
      });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, data: buf, mimeType: "audio/opus" };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

function extensionFor(mimeType: string): string {
  const match = /audio\/(\w+)/.exec(mimeType);
  return match?.[1] ?? "ogg";
}
