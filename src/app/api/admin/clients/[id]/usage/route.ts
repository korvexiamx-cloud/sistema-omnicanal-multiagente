import { eq } from "drizzle-orm";
import { withSuperAdmin } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { getAiKeyMode } from "@/server/ai/credentials";
import { getFishApiKeyByOrg } from "@/server/ai/fish-credentials";
import { getAiUsageSummary } from "@/server/ai/usage";
import { getFreeQuotaUsage } from "@/server/whatsapp/free-quota";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Consumo del mes de un cliente: API de IA y respuestas de WhatsApp (para saber qué cobrarle). */
export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const [ai, whatsapp] = await Promise.all([getAiUsageSummary(id), getFreeQuotaUsage(id).catch(() => null)]);
  const [org] = await getDb()
    .select({ m: schema.organization.aiCostMultiplier, v: schema.organization.voiceCostMultiplier })
    .from(schema.organization)
    .where(eq(schema.organization.id, id))
    .limit(1);
  const mode = await getAiKeyMode(id);
  const multiplier = Math.max(1, org?.m ?? 1);
  // Si la API es del cliente, no hay cobro tuyo: facturado = 0 y ganancia = 0.
  const factor = mode === "operator" ? multiplier : 0;
  const round = (n: number) => Math.round(n * 100) / 100;
  // La voz (Fish Audio) se cobra con su propio multiplicador y solo si el operador cargó la key de Fish del cliente.
  const voiceMultiplier = Math.max(1, org?.v ?? 1);
  const voiceFactor = (await getFishApiKeyByOrg(id)) ? voiceMultiplier : 0;
  const { fish, ...aiOnly } = ai;
  return Response.json({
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
  });
});
