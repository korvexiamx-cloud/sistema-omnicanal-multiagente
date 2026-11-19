import { withPage } from "@/lib/api";
import { listRuns } from "@/server/automations/store";

export const dynamic = "force-dynamic";

/** Historial de corridas (últimas 30 por omisión): qué se ejecutó, con quién y cómo le fue a cada paso. */
export const GET = withPage("settings-automations", async (session, req: Request) => {
  const url = new URL(req.url);
  const flowId = url.searchParams.get("flowId") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? "30");
  return Response.json({
    runs: await listRuns(session.organizationId, { flowId, limit: Number.isFinite(limit) && limit > 0 ? limit : 30 }),
  });
});
