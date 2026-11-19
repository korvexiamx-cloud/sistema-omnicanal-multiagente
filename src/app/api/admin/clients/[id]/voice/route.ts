import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { audioPatchSchema, loadAudioSettings, saveAudioSettings } from "@/server/ai/audio-settings";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Notas de voz de un cliente desde el administrador del operador: lo mismo que ve en Ajustes → IA (entender audios,
 * mensaje cuando no se puede escuchar, responder con nota de voz, modelo y voz). Es del negocio entero: se aplica al
 * agente principal.
 */
export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  return Response.json(await loadAudioSettings(id));
});

export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, audioPatchSchema);
  if (!body.ok) return body.response;
  const saved = await saveAudioSettings(id, body.data);
  if (!saved) return apiError(404, "not_found", "Cliente o perfil del agente no encontrado");
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId },
    action: "voice.settings_changed",
    entityType: "organization",
    entityId: id,
    metadata: { fields: Object.keys(body.data) },
  });
  return Response.json({ ok: true });
});
