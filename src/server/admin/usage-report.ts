import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { usdMxnRate } from "@/lib/fx";
import { getAiKeyMode } from "@/server/ai/credentials";
import { getFishApiKeyByOrg } from "@/server/ai/fish-credentials";
import { getAiUsageSummary } from "@/server/ai/usage";
import { getFreeQuotaUsage } from "@/server/whatsapp/free-quota";

/** Consumo de IA y voz de un cliente (con lo que se le cobra) y el histórico mensual de todos. Lo usan las pantallas del panel y `/api/admin`. */

const round = (n: number): number => Math.round(n * 100) / 100;

export async function getClientUsage(id: string) {
  const [ai, whatsapp] = await Promise.all([getAiUsageSummary(id), getFreeQuotaUsage(id).catch(() => null)]);
  const [org] = await getDb()
    .select({ m: schema.organization.aiCostMultiplier, v: schema.organization.voiceCostMultiplier })
    .from(schema.organization)
    .where(eq(schema.organization.id, id))
    .limit(1);
  const mode = await getAiKeyMode(id);
  const multiplier = Math.max(1, org?.m ?? 1);
  // Solo se cobra la API de IA cuando la key es del operador.
  const factor = mode === "operator" ? multiplier : 0;
  const voiceMultiplier = Math.max(1, org?.v ?? 1);
  const voiceFactor = (await getFishApiKeyByOrg(id)) ? voiceMultiplier : 0;
  const { fish, ...aiOnly } = ai;
  return {
    ai: {
      ...aiOnly,
      multiplier,
      billedUsd: round(ai.costUsd * factor),
      projectedBilledUsd: round(ai.projectedCostUsd * factor),
      profitUsd: round(ai.costUsd * (factor - (factor > 0 ? 1 : 0))),
    },
    voice: {
      provider: "fish",
      calls: fish.calls,
      chars: fish.chars,
      costUsd: fish.costUsd,
      projectedCostUsd: fish.projectedCostUsd,
      unpricedCalls: fish.unpricedCalls,
      usdMxnRate: ai.usdMxnRate,
      multiplier: voiceMultiplier,
      keyConfigured: voiceFactor > 0,
      billedUsd: round(fish.costUsd * voiceFactor),
      projectedBilledUsd: round(fish.projectedCostUsd * voiceFactor),
      profitUsd: round(fish.costUsd * (voiceFactor - (voiceFactor > 0 ? 1 : 0))),
    },
    whatsapp,
  };
}

export type ClientUsage = Awaited<ReturnType<typeof getClientUsage>>;

export async function getUsageHistory(monthsBack = 12) {
  const months = Math.min(24, Math.max(1, Number.isFinite(monthsBack) ? Math.floor(monthsBack) : 12));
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
      cost: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}) filter (where ${schema.aiUsage.provider} <> 'fish'),0)::float8`,
      voiceCalls: sql<number>`count(*) filter (where ${schema.aiUsage.provider} = 'fish')::int`,
      voiceCost: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}) filter (where ${schema.aiUsage.provider} = 'fish'),0)::float8`,
    })
    .from(schema.aiUsage)
    .where(sql`${schema.aiUsage.createdAt} >= ${since.toISOString()}`)
    .groupBy(schema.aiUsage.organizationId, month);
  return {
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
  };
}
