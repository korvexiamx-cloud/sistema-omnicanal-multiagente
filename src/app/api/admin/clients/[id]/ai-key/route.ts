import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { AiConnectionError, testAiConnection } from "@/lib/ai";
import { deleteAiCredentials, saveAiCredentials } from "@/server/ai/credentials";
import { getOrgSources, setOrgSources } from "@/server/ai/source";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const putSchema = z.object({
  apiKey: z.string().trim().min(1),
  model: z.string().trim().min(1).default("gpt-4o-mini"),
});

/**
 * el operador carga la API key de un cliente (la que el operador paga). Queda marcada
 * `provided_by = 'operator'`: el cliente la ve como "API del operador" en su Estado
 * del CRM. Si el cliente luego pega una key suya, vuelve a 'client' sola.
 */
export const PUT = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  try {
    await testAiConnection({ provider: "openai", apiKey: body.data.apiKey, baseUrl: null });
  } catch (err) {
    if (err instanceof AiConnectionError) return apiError(422, "ai_invalid", err.message);
    throw err;
  }
  await saveAiCredentials({
    organizationId: id,
    provider: "openai",
    apiKey: body.data.apiKey,
    model: body.data.model ?? "gpt-4o-mini",
    providedBy: "operator",
  });
  // Un negocio de autoservicio que aún no eligió (o eligió su propia llave) pasa a usar la del operador al cargársela;
  // uno de siempre (fuente NULL) se queda como estaba.
  const { aiSource } = await getOrgSources(id);
  if (aiSource === "pendiente" || aiSource === "own") await setOrgSources(id, { aiSource: "operator" });
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "admin.ai_key.put",
    entityType: "organization",
    entityId: id,
  });
  return Response.json({ ok: true });
});

/** Quita la key del cliente: vuelve a usar la de la instancia (el operador). */
export const DELETE = withSuperAdmin(async (admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  await deleteAiCredentials(id);
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "admin.ai_key.delete",
    entityType: "organization",
    entityId: id,
  });
  return Response.json({ ok: true });
});
