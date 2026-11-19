import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { audioPatchSchema, loadAudioSettings, saveAudioSettings } from "@/server/ai/audio-settings";

export const dynamic = "force-dynamic";

/**
 * Notas de voz por organización (Ajustes → IA): interruptor y texto que se
 * manda cuando no se puede escuchar un audio, además de la respuesta hablada
 * (interruptor + modelo/voz de TTS). Reusa la key de IA que cargal operador (cuando
 * es OpenAI) — ya no pide una key de audio aparte. `legacyOwnKey` es de una
 * conexión anterior a esta unificación; ya no hay UI para crear una, solo se
 * sigue honrando si existe. La lectura y la escritura viven en
 * `server/ai/audio-settings.ts` (las comparte el administrador del operador).
 */
export const GET = withPage("settings-ai", async (session) => {
  return Response.json(await loadAudioSettings(session.organizationId));
});

export const PUT = withCapability("ai_settings", async (session, req: Request) => {
  const body = await parseBody(req, audioPatchSchema);
  if (!body.ok) return body.response;
  const saved = await saveAudioSettings(session.organizationId, body.data);
  if (!saved) return apiError(404, "not_found", "Perfil del agente no encontrado");
  return Response.json({ ok: true });
});
