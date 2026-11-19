import { withSuperAdmin } from "@/lib/api";
import { reactivateClientOrganization } from "@/server/admin/clients";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const POST = withSuperAdmin(async (admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  await reactivateClientOrganization(id);

  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "organization.reactivated",
    entityType: "organization",
    entityId: id,
  });

  return Response.json({ ok: true });
});
