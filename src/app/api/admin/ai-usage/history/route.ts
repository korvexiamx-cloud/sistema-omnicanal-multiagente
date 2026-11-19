import { withSuperAdmin } from "@/lib/api";
import { getUsageHistory } from "@/server/admin/usage-report";

export const dynamic = "force-dynamic";

/** Consumo de IA y voz por cliente y por mes (costo real). `?months=` de 1 a 24; 12 por omisión. */
export const GET = withSuperAdmin(async (_admin, req: Request) => {
  const n = Number(new URL(req.url).searchParams.get("months") ?? 12);
  return Response.json(await getUsageHistory(n));
});
