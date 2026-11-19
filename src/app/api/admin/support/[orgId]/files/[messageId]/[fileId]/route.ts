import { withSuperAdmin } from "@/lib/api";
import { serveSupportFile } from "@/server/support/serve";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ orgId: string; messageId: string; fileId: string }> };

export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Ctx) => {
  const { orgId, messageId, fileId } = await ctx.params;
  return serveSupportFile(orgId, messageId, fileId);
});
