import { apiError, withCapability } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { deleteAgent } from "@/server/agents/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Borra un agente extra; sus canales vuelven al principal. */
export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const r = await deleteAgent(session.organizationId, id);
  if (!r.ok) return apiError(r.code === "not_found" ? 404 : 409, r.code, r.message);
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "agent.deleted",
    entityType: "agent_profile",
    entityId: id,
  });
  return Response.json({ ok: true });
});
