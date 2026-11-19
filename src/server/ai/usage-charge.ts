import { and, eq, gte, lt, sql } from "drizzle-orm";
import { usdMxnRate } from "@/lib/fx";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { chargeAmounts, chargeFactors, type ChargeAmounts } from "@/lib/usage-charge";
import { getAiKeyMode } from "@/server/ai/credentials";
import { getFishApiKeyByOrg } from "@/server/ai/fish-credentials";

/**
 * Consumo de IA y voz PENDIENTE DE COBRO de un negocio: lo gastado desde `organization.usage_billed_upto` hasta `to`,
 * ya con los multiplicadores del operador. Reglas de cuenta en `lib/usage-charge.ts` (pura). El administrador lo suma a la
 * factura de Stripe (`GET /api/admin/clients/[id]/usage-charge`) y después avanza el registro (`POST`, idempotente).
 */

export type UsageCharge = ChargeAmounts & {
  from: string;
  to: string;
  usdMxnRate: number;
  /** ¿A este negocio se le cobra algo de IA/voz? (llave propia de un negocio de siempre y sin Fish del operador = no). */
  billable: boolean;
};

export async function getUsageCharge(organizationId: string, to: Date = new Date()): Promise<UsageCharge> {
  const db = getDb();
  const [org] = await db
    .select({
      from: schema.organization.usageBilledUpto,
      m: schema.organization.aiCostMultiplier,
      v: schema.organization.voiceCostMultiplier,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const from = org?.from ?? to;
  const [aiMode, fishKey] = await Promise.all([getAiKeyMode(organizationId), getFishApiKeyByOrg(organizationId)]);
  const factors = chargeFactors({
    aiMode,
    aiMultiplier: org?.m ?? 1,
    hasFishKey: Boolean(fishKey),
    voiceMultiplier: org?.v ?? 1,
  });
  const window = scoped(schema.aiUsage.organizationId, organizationId, gte(schema.aiUsage.createdAt, from), lt(schema.aiUsage.createdAt, to));
  const [row] = await db
    .select({
      ai: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}) filter (where ${schema.aiUsage.provider} <> 'fish'), 0)::float8`,
      fish: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}) filter (where ${schema.aiUsage.provider} = 'fish'), 0)::float8`,
    })
    .from(schema.aiUsage)
    .where(window);
  const rate = usdMxnRate();
  const amounts = chargeAmounts({ aiCostMicroUsd: row?.ai ?? 0, fishCostMicroUsd: row?.fish ?? 0, factors, usdMxnRate: rate });
  return { ...amounts, from: from.toISOString(), to: to.toISOString(), usdMxnRate: rate, billable: factors.ai > 0 || factors.voice > 0 };
}

/**
 * Avanza «cobrado hasta» a `to`, una sola vez por `ref` (la factura de Stripe). Repetir el mismo `ref` o mandar un `to` más
 * viejo no hace nada. Devuelve si avanzó.
 */
export async function commitUsageCharge(organizationId: string, to: Date, ref: string): Promise<boolean> {
  const rows = await getDb()
    .update(schema.organization)
    .set({ usageBilledUpto: to, usageBilledRef: ref })
    .where(
      and(
        eq(schema.organization.id, organizationId),
        lt(schema.organization.usageBilledUpto, to),
        sql`${schema.organization.usageBilledRef} is distinct from ${ref}`
      )
    )
    .returning({ id: schema.organization.id });
  return rows.length > 0;
}
