import { withSuperAdmin } from "@/lib/api";
import { getUserImage, imageResponse } from "@/server/support/identity";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ orgId: string; userId: string }> };

/** La foto de perfil de quien escribió desde el negocio; 404 si no tiene. */
export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Ctx) => {
  const { orgId, userId } = await ctx.params;
  return imageResponse(await getUserImage(orgId, userId));
});
