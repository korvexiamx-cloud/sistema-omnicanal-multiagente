import { withSuperAdmin } from "@/lib/api";
import { getClientUsage } from "@/server/admin/usage-report";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Consumo de IA y voz del mes de un cliente, con lo que se le cobra según los multiplicadores del operador. */
export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  return Response.json(await getClientUsage(id));
});
