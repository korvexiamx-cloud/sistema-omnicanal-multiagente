import { apiError, withCapability } from "@/lib/api";
import { synthesizeForOrg } from "@/server/ai/voice-synth";

export const dynamic = "force-dynamic";

/**
 * «Probar voz» (Ajustes → IA → Notas de voz): genera una frase corta con el proveedor y la voz que el negocio tiene
 * elegidos y la devuelve para escucharla ahí mismo. Es la forma de comprobar la key y el ID de la voz sin esperar a
 * que un cliente mande un audio. No se manda a ningún canal ni se guarda como mensaje.
 */
const SAMPLE = "Hola, esta es una prueba de la voz de tu agente. Si me escuchas bien, ya quedó lista.";

export const POST = withCapability("ai_settings", async (session) => {
  const speech = await synthesizeForOrg(SAMPLE, session.organizationId);
  if (!speech.ok) return apiError(422, "voice_failed", `No se pudo generar la voz: ${speech.detail}`);
  return Response.json({ ok: true, mimeType: speech.mimeType, audioBase64: speech.data.toString("base64") });
});
