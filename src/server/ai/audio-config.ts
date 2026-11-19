import { getDb, schema } from "@/lib/db";
import { decideVoiceKey } from "@/lib/ai-source";
import { isAudioConfigured } from "@/lib/env";
import { getAiCredentialsByOrg } from "@/server/ai/credentials";
import { getOrgSources } from "@/server/ai/source";
import { getAudioApiKeyByOrg } from "@/server/ai/audio-credentials";

import { agentCondition } from "@/server/agents/resolve";
/**
 * Key de audio que usa una organización: reusa la key de Proveedor de IA
 * cuando esta es de OpenAI (única que transcribe), o cae a la key propia de
 * audio de una conexión anterior (legado, ya sin UI para crear una nueva), o
 * a la de la instancia (`AUDIO_API_KEY`). `null` si no hay ninguna.
 */
async function getEffectiveAudioKey(organizationId: string): Promise<string | null> {
  const aiCreds = await getAiCredentialsByOrg(organizationId);
  const ownAudio = await getAudioApiKeyByOrg(organizationId);
  const sources = await getOrgSources(organizationId);
  // Quién paga la voz (lib/ai-source.ts): sin elegir no hay voz; con llave propia nunca se usa la del operador. Los negocios de siempre (fuente NULL) conservan el orden de antes.
  const decision = decideVoiceKey({
    source: sources.voiceSource,
    aiKeyOpenai: aiCreds?.provider === "openai" ? { providedBy: aiCreds.providedBy } : null,
    ownAudioKey: Boolean(ownAudio),
    hasInstanceKey: isAudioConfigured(),
  });
  if (decision.use === "ai_key" && aiCreds) return aiCreds.apiKey;
  if (decision.use === "own_audio") return ownAudio;
  if (decision.use === "instance") return process.env.AUDIO_API_KEY!.trim();
  return null;
}

/**
 * ¿Debe esta organización transcribir las notas de voz? Devuelve la key (y las
 * preferencias de respuesta hablada) si SÍ, o `null`. Interruptor del negocio:
 * `null` en BD = automático (encendido si hay key), `false` = lo apagó,
 * `true` = lo encendió.
 */
export async function resolveAudioForOrg(organizationId: string): Promise<{
  apiKey: string;
  /** `null` = sin preferencia explícita del negocio; usar `AI_VOICE_REPLIES` de la instancia. */
  voiceRepliesEnabled: boolean | null;
  /** `null` = usar el `AUDIO_TTS_MODEL`/`AUDIO_TTS_VOICE` de la instancia. */
  ttsModel: string | null;
  ttsVoice: string | null;
} | null> {
  const db = getDb();
  const rows = await db
    .select({
      enabled: schema.agentProfile.voiceNotesEnabled,
      voiceRepliesEnabled: schema.agentProfile.voiceRepliesEnabled,
      ttsModel: schema.agentProfile.ttsModel,
      ttsVoice: schema.agentProfile.ttsVoice,
    })
    .from(schema.agentProfile)
    .where(agentCondition(organizationId))
    .limit(1);
  if (rows[0]?.enabled === false) return null;
  const apiKey = await getEffectiveAudioKey(organizationId);
  if (!apiKey) return null;
  return {
    apiKey,
    voiceRepliesEnabled: rows[0]?.voiceRepliesEnabled ?? null,
    ttsModel: rows[0]?.ttsModel ?? null,
    ttsVoice: rows[0]?.ttsVoice ?? null,
  };
}
