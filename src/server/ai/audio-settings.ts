import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { getEnv, isAudioConfigured } from "@/lib/env";
import { DEFAULT_VOICE_FALLBACK_TEXT, MAX_VOICE_FALLBACK_LENGTH } from "@/lib/voice-notes";
import { decideVoiceKey } from "@/lib/ai-source";
import { getAiCredentialsByOrg } from "@/server/ai/credentials";
import { getOrgSources } from "@/server/ai/source";
import { getAudioApiKeyByOrg } from "@/server/ai/audio-credentials";
import { getFishApiKeyByOrg } from "@/server/ai/fish-credentials";
import { DEFAULT_FISH_MODEL, FISH_TTS_MODELS } from "@/lib/ai/fish-speech";
import { agentCondition } from "@/server/agents/resolve";

/**
 * Notas de voz de un negocio (agente principal): UNA lectura y UNA escritura que comparten la pantalla del cliente
 * (Ajustes → IA, `/api/settings/audio`) y el administrador del operador (`/api/admin/clients/[id]/voice`).
 */

export const audioPatchSchema = z.object({
  enabled: z.boolean().optional(),
  fallbackText: z.string().max(MAX_VOICE_FALLBACK_LENGTH).nullable().optional(),
  voiceRepliesEnabled: z.boolean().nullable().optional(),
  ttsModel: z.string().trim().min(1).nullable().optional(),
  ttsVoice: z.string().trim().min(1).nullable().optional(),
  fishVoiceId: z.string().trim().min(1).max(200).nullable().optional(),
  fishModel: z.enum(FISH_TTS_MODELS).nullable().optional(),
});
export type AudioPatch = z.infer<typeof audioPatchSchema>;

export async function loadAudioSettings(organizationId: string) {
  const db = getDb();
  const rows = await db
    .select({
      enabled: schema.agentProfile.voiceNotesEnabled,
      fallbackText: schema.agentProfile.voiceNotesFallbackText,
      voiceRepliesEnabled: schema.agentProfile.voiceRepliesEnabled,
      ttsModel: schema.agentProfile.ttsModel,
      ttsVoice: schema.agentProfile.ttsVoice,
      ttsProvider: schema.agentProfile.ttsProvider,
      fishVoiceId: schema.agentProfile.fishVoiceId,
      fishModel: schema.agentProfile.fishModel,
    })
    .from(schema.agentProfile)
    .where(agentCondition(organizationId))
    .limit(1);
  const profile = rows[0];

  const fishKey = await getFishApiKeyByOrg(organizationId);
  const aiCreds = await getAiCredentialsByOrg(organizationId);
  const ownAudio = await getAudioApiKeyByOrg(organizationId);
  const sources = await getOrgSources(organizationId);
  // Misma decisión que `resolveAudioForOrg` (`lib/ai-source.ts`): lo que la pantalla muestra es lo que de verdad corre.
  const decision = decideVoiceKey({
    source: sources.voiceSource,
    aiKeyOpenai: aiCreds?.provider === "openai" ? { providedBy: aiCreds.providedBy } : null,
    ownAudioKey: Boolean(ownAudio),
    hasInstanceKey: isAudioConfigured(),
  });
  const usingAiKey = decision.use === "ai_key";
  const instanceKey = decision.use === "instance";
  const hasKey = decision.use !== "none";

  // `null` en BD = automático: encendido si hay una key disponible.
  const enabled = profile?.enabled ?? hasKey;
  const env = getEnv();
  return {
    enabled,
    /** Encendido Y con key: solo entonces el agente transcribe de verdad. */
    active: enabled && hasKey,
    usingAiKey,
    aiProvider: aiCreds?.provider ?? null,
    /** Las llaves las cargal operador: el cliente solo ve si hay una, nunca ni sus últimos 4. */
    keyLast4: null,
    keyConfigured: hasKey,
    /** De dónde viene lo que falta: `pendiente`/`own_missing` (ver `noAiMessage`); `null` si hay llave. */
    voiceBlockedReason: decision.reason ?? null,
    voiceSource: sources.voiceSource,
    instanceKey,
    fallbackText: profile?.fallbackText ?? null,
    defaultFallbackText: DEFAULT_VOICE_FALLBACK_TEXT,
    /** `null` = sin preferencia del negocio; hereda el interruptor de instancia (`instanceVoiceReplies`). */
    voiceRepliesEnabled: profile?.voiceRepliesEnabled ?? null,
    instanceVoiceReplies: env.AI_VOICE_REPLIES === "on",
    ttsModel: profile?.ttsModel ?? null,
    ttsVoice: profile?.ttsVoice ?? null,
    defaultTtsModel: env.AUDIO_TTS_MODEL,
    defaultTtsVoice: env.AUDIO_TTS_VOICE,
    /** Quién genera la voz de las respuestas: OpenAI (por defecto) o Fish Audio. */
    ttsProvider: profile?.ttsProvider ?? "openai",
    fish: {
      /** La key la cargal operador y nunca sale: solo si existe. */
      keyConfigured: Boolean(fishKey),
      voiceId: profile?.fishVoiceId ?? null,
      model: profile?.fishModel ?? null,
      defaultModel: DEFAULT_FISH_MODEL,
      models: FISH_TTS_MODELS,
      /** Lista para hablar: tiene key y voz. */
      ready: Boolean(fishKey && profile?.fishVoiceId?.trim()),
    },
  };
}

/** Guarda lo que venga (lo ausente no se toca). `false` = el negocio no tiene perfil de agente. */
export async function saveAudioSettings(organizationId: string, input: AudioPatch): Promise<boolean> {
  const patch: Partial<typeof schema.agentProfile.$inferInsert> = {};
  if (input.enabled !== undefined) patch.voiceNotesEnabled = input.enabled;
  if (input.fallbackText !== undefined) patch.voiceNotesFallbackText = input.fallbackText?.trim() || null;
  if (input.voiceRepliesEnabled !== undefined) patch.voiceRepliesEnabled = input.voiceRepliesEnabled;
  if (input.ttsModel !== undefined) patch.ttsModel = input.ttsModel;
  if (input.ttsVoice !== undefined) patch.ttsVoice = input.ttsVoice;
  if (input.fishVoiceId !== undefined) patch.fishVoiceId = input.fishVoiceId;
  if (input.fishModel !== undefined) patch.fishModel = input.fishModel;
  if (Object.keys(patch).length === 0) return true;
  const updated = await getDb()
    .update(schema.agentProfile)
    .set({ ...patch, updatedAt: new Date() })
    .where(agentCondition(organizationId))
    .returning({ id: schema.agentProfile.id });
  return Boolean(updated[0]);
}
