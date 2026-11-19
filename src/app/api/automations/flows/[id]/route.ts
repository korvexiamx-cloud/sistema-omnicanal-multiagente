import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { flowInputSchema } from "@/lib/automation-flows";
import { logAudit } from "@/server/audit/log";
import { deleteFlow, updateFlow } from "@/server/automations/store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = flowInputSchema.partial().extend({ enabled: z.boolean().optional() });

export const PATCH = withCapability("channels", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const r = await updateFlow(session.organizationId, id, body.data);
  if (!r.ok) return apiError(r.status, "invalid", r.message);
  if (body.data.enabled !== undefined) {
    await logAudit({
      organizationId: session.organizationId,
      actor: { userId: session.userId },
      action: body.data.enabled ? "automation.flow_enabled" : "automation.flow_disabled",
      entityType: "automation_flow",
      entityId: id,
      metadata: { name: r.value.name },
    });
  }
  return Response.json({ flow: r.value });
});

export const DELETE = withCapability("channels", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (!(await deleteFlow(session.organizationId, id))) return apiError(404, "not_found", "Ese flujo ya no existe.");
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "automation.flow_deleted",
    entityType: "automation_flow",
    entityId: id,
  });
  return Response.json({ deleted: true });
});
