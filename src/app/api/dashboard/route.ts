import { withPage } from "@/lib/api";
import { isChannel } from "@/lib/channels";
import { getDashboardMetrics } from "@/server/dashboard/metrics";

export const dynamic = "force-dynamic";

/** Dashboard: métricas agregadas (IA vs humano, mapa de calor). Solo propietario/admin. */
export const GET = withPage("dashboard", async (session, req: Request) => {
  const url = new URL(req.url);
  const ch = url.searchParams.get("channel") ?? "all";
  const channel = isChannel(ch) ? ch : "all";
  const days = url.searchParams.get("days") === "30" ? 30 : 7;
  return Response.json(await getDashboardMetrics(session.organizationId, channel, days));
});
