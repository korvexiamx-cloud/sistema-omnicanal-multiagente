import { apiError, parseBody, withCapability } from "@/lib/api";
import { macroInputSchema } from "@/lib/automation-flows";
import { logAudit } from "@/server/audit/log";
import { deleteMacro, updateMacro } from "@/server/automations/store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const PATCH = withCapability("channels", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, macroInputSchema.partial());
  if (!body.ok) return body.response;
  const r = await updateMacro(session.organizationId, id, body.data);
  if (!r.ok) return apiError(r.status, "invalid", r.message);
  return Response.json({ macro: r.value });
});

export const DELETE = withCapability("channels", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (!(await deleteMacro(session.organizationId, id))) return apiError(404, "not_found", "Esa macro ya no existe.");
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "automation.macro_deleted",
    entityType: "automation_macro",
    entityId: id,
  });
  return Response.json({ deleted: true });
});
