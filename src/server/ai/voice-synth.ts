import { getDb, schema } from "@/lib/db";
import { synthesizeSpeech, type SynthesizeResult } from "@/lib/ai/speech";
import { synthesizeWithFish } from "@/lib/ai/fish-speech";
import { resolveAudioForOrg } from "@/server/ai/audio-config";
import { getOrgSources } from "@/server/ai/source";
import { getFishApiKeyByOrg } from "@/server/ai/fish-credentials";

import { agentCondition } from "@/server/agents/resolve";
/**
 * La voz de las respuestas del agente: cada negocio elige quién la genera (`agent_profile.tts_provider`): OpenAI (con la
 * key de Proveedor de IA) o Fish Audio (con su propia key y su voz). Transcribir los audios del cliente sigue siendo de
 * OpenAI en cualquier caso. Un fallo aquí nunca tumba el turno: quien llama ya mandó el texto y solo se queda sin la nota.
 */
export async function synthesizeForOrg(text: string, organizationId: string): Promise<SynthesizeResult> {
  const rows = await getDb()
    .select({
      provider: schema.agentProfile.ttsProvider,
      fishVoiceId: schema.agentProfile.fishVoiceId,
      fishModel: schema.agentProfile.fishModel,
    })
    .from(schema.agentProfile)
    .where(agentCondition(organizationId))
    .limit(1);
  const cfg = rows[0];

  // Quién paga la voz (`lib/ai-source.ts`): sin elegir no hay voz, con llave propia no se usa Fish (la key de Fish la
  // pone y cobral operador) y la del operador se cobra aparte. Negocios de siempre (NULL): sin cambios.
  const { voiceSource } = await getOrgSources(organizationId);
  if (voiceSource === "pendiente") return { ok: false, detail: "la voz aún no está activada: falta elegir quién la paga" };

  if (cfg?.provider === "fish" && voiceSource !== "own") {
    const apiKey = await getFishApiKeyByOrg(organizationId);
    if (!apiKey) return { ok: false, detail: "Fish Audio está elegido pero no hay API key" };
    if (!cfg.fishVoiceId?.trim()) return { ok: false, detail: "Fish Audio está elegido pero falta el ID de la voz" };
    return synthesizeWithFish({ text, apiKey, voiceId: cfg.fishVoiceId, model: cfg.fishModel, organizationId });
  }

  const audio = await resolveAudioForOrg(organizationId);
  // Sin llave resuelta, `synthesizeSpeech` caería a `AUDIO_API_KEY` de la instancia: solo se permite a los negocios de siempre.
  if (!audio && voiceSource !== null) return { ok: false, detail: "no hay una llave de voz disponible para este negocio" };
  return synthesizeSpeech(text, audio?.apiKey, audio?.ttsModel, audio?.ttsVoice, organizationId);
}
