import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { suspendClientOrganization } from "@/server/admin/clients";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ reason: z.string().trim().max(500).nullable() });

/** Pausa el servicio: corta el login del dueño y el agente deja de responder. */
export const POST = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  await suspendClientOrganization(id, body.data.reason);

  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "organization.suspended",
    entityType: "organization",
    entityId: id,
    metadata: { reason: body.data.reason },
  });

  return Response.json({ ok: true });
});
