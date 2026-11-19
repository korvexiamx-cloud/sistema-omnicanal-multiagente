import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { deleteFishApiKey, saveFishApiKey } from "@/server/ai/fish-credentials";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const putSchema = z.object({
  apiKey: z.string().trim().min(8).max(300),
});

/** el operador carga la API key de Fish Audio de un cliente (cifrada; el cliente nunca la ve). */
export const PUT = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  await saveFishApiKey(id, body.data.apiKey);
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "admin.voice_key.put",
    entityType: "organization",
    entityId: id,
  });
  return Response.json({ ok: true });
});

/** Quita la key de Fish Audio del cliente. */
export const DELETE = withSuperAdmin(async (admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  await deleteFishApiKey(id);
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "admin.voice_key.delete",
    entityType: "organization",
    entityId: id,
  });
  return Response.json({ ok: true });
});
