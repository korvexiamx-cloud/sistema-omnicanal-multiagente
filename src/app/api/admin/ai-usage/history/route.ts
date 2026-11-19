import { sql } from "drizzle-orm";
import { withSuperAdmin } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { usdMxnRate } from "@/lib/fx";

export const dynamic = "force-dynamic";

/**
 * Historial mensual del consumo de la API de IA, por cliente (para cobrar mes con mes).
 * `?months=N` (1–24, por defecto 12). Devuelve costo real por mes; el multiplicador
 * y el modo de API los aplica el panel con los datos actuales del cliente.
 */
export const GET = withSuperAdmin(async (_admin, req: Request) => {
  const n = Number(new URL(req.url).searchParams.get("months") ?? 12);
  const months = Math.min(24, Math.max(1, Number.isFinite(n) ? Math.floor(n) : 12));
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  const month = sql<string>`to_char(date_trunc('month', ${schema.aiUsage.createdAt} at time zone 'UTC'), 'YYYY-MM')`;
  const rows = await getDb()
    .select({
      organizationId: schema.aiUsage.organizationId,
      month,
      calls: sql<number>`count(*) filter (where ${schema.aiUsage.provider} <> 'fish')::int`,
      inputTokens: sql<number>`coalesce(sum(${schema.aiUsage.inputTokens}),0)::float8`,
      outputTokens: sql<number>`coalesce(sum(${schema.aiUsage.outputTokens}),0)::float8`,
      // La voz de Fish Audio va aparte (otro multiplicador): no suma a la API de IA.
      cost: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}) filter (where ${schema.aiUsage.provider} <> 'fish'),0)::float8`,
      voiceCalls: sql<number>`count(*) filter (where ${schema.aiUsage.provider} = 'fish')::int`,
      voiceCost: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}) filter (where ${schema.aiUsage.provider} = 'fish'),0)::float8`,
    })
    .from(schema.aiUsage)
    .where(sql`${schema.aiUsage.createdAt} >= ${since.toISOString()}`)
    .groupBy(schema.aiUsage.organizationId, month);
  return Response.json({
    usdMxnRate: usdMxnRate(),
    rows: rows.map((r) => ({
      organizationId: r.organizationId,
      month: r.month,
      calls: r.calls,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      costUsd: Math.round((r.cost / 1e6) * 10000) / 10000,
      voiceCalls: r.voiceCalls,
      voiceCostUsd: Math.round((r.voiceCost / 1e6) * 10000) / 10000,
    })),
  });
});
