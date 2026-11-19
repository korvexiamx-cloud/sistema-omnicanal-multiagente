import { withSuperAdmin } from "@/lib/api";
import { getOrganizationImage, imageResponse } from "@/server/support/identity";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ orgId: string }> };

/** La imagen (logo) del negocio; 404 si no tiene. */
export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Ctx) => {
  const { orgId } = await ctx.params;
  return imageResponse(await getOrganizationImage(orgId));
});
