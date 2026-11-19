import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { updateClientMaxAgents } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ maxAgents: z.number().int().min(1).max(50) });

/**
 * Cuántos agentes de IA puede tener el cliente (el principal cuenta). Por defecto 1 y nunca menos. Si se baja por
 * debajo de los que ya tiene, los conserva y solo se le impide crear más.
 */
export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const ok = await updateClientMaxAgents(id, body.data.maxAgents);
  if (!ok) return apiError(404, "not_found", "Cliente no encontrado");
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId },
    action: "agent.limit_changed",
    entityType: "organization",
    entityId: id,
    metadata: { maxAgents: body.data.maxAgents },
  });
  return Response.json({ ok: true, maxAgents: body.data.maxAgents });
});
