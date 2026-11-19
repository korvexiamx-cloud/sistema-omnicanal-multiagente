import { apiError, withSuperAdmin } from "@/lib/api";
import { markReadByStaff, organizationExists } from "@/server/support/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ orgId: string }> };

export const POST = withSuperAdmin(async (_admin, _req: Request, ctx: Ctx) => {
  const { orgId } = await ctx.params;
  if (!(await organizationExists(orgId))) return apiError(404, "not_found", "Negocio no encontrado");
  await markReadByStaff(orgId);
  return Response.json({ ok: true });
});
