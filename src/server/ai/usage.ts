import { usdMxnRate } from "@/lib/fx";
import { eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { estimateCostMicroUsd } from "@/lib/ai/pricing";
import { monthWindow } from "@/server/whatsapp/free-quota";

type UsageInput = {
  organizationId: string;
  kind: "chat" | "stt" | "tts";
  provider: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  chars?: number;
  bytes?: number;
  seconds?: number;
};

/** Registra una llamada. Nunca lanza: contar el gasto no puede tumbar un turno. */
export async function recordAiUsage(u: UsageInput): Promise<void> {
  try {
    await getDb()
      .insert(schema.aiUsage)
      .values({
        id: newId("aiUsage"),
        organizationId: u.organizationId,
        kind: u.kind,
        provider: u.provider,
        model: u.model,
        inputTokens: u.inputTokens ?? 0,
        outputTokens: u.outputTokens ?? 0,
        chars: u.chars ?? 0,
        costMicroUsd: estimateCostMicroUsd(u),
      });
  } catch (err) {
    console.warn("[ia] no se pudo registrar el consumo:", err);
  }
}

/** Consumo de voz de un proveedor en el mes (transcribir y/o hablar). */
type VoiceUsageRow = {
  provider: "openai" | "fish";
  /** Nombre para mostrar. */
  label: string;
  sttCalls: number;
  ttsCalls: number;
  ttsChars: number;
  costUsd: number;
  unpricedCalls: number;
};

const PROVIDER_LABELS: Record<string, string> = { openai: "OpenAI", fish: "Fish Audio" };

type AiUsageSummary = {
  periodStart: string;
  resetsAt: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  ttsChars: number;
  sttCalls: number;
  costUsd: number;
  /** Llamadas sin tarifa conocida (su costo no está en el total). */
  unpricedCalls: number;
  projectedCostUsd: number;
  /** Tipo de cambio USD→MXN de referencia. */
  usdMxnRate: number;
  /** Voz de OpenAI del mes (transcribe y puede hablar): ya va dentro del total de la API de IA. */
  voice: VoiceUsageRow[];
  /**
   * Voz de Fish Audio del mes: se cuenta APARTE (otra key, otro multiplicador) y NO suma al total de la API de IA.
   * `costUsd` es el costo real; quien lo muestra al cliente lo multiplica con `getEffectiveVoiceMultiplier`.
   */
  fish: FishUsage;
};

type FishUsage = {
  calls: number;
  chars: number;
  costUsd: number;
  unpricedCalls: number;
  projectedCostUsd: number;
};

export async function getAiUsageSummary(
  organizationId: string,
  now: Date = new Date()
): Promise<AiUsageSummary> {
  const { start, end } = monthWindow(now);
  const [r] = await getDb()
    .select({
      calls: sql<number>`count(*)::int`,
      inTok: sql<number>`coalesce(sum(${schema.aiUsage.inputTokens}),0)::int`,
      outTok: sql<number>`coalesce(sum(${schema.aiUsage.outputTokens}),0)::int`,
      chars: sql<number>`coalesce(sum(${schema.aiUsage.chars}),0)::int`,
      stt: sql<number>`count(*) filter (where ${schema.aiUsage.kind} = 'stt')::int`,
      cost: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}),0)::float8`,
      unpriced: sql<number>`count(*) filter (where ${schema.aiUsage.costMicroUsd} is null)::int`,
    })
    .from(schema.aiUsage)
    .where(
      scoped(
        schema.aiUsage.organizationId,
        organizationId,
        gte(schema.aiUsage.createdAt, start),
        lt(schema.aiUsage.createdAt, end),
        ne(schema.aiUsage.provider, "fish")
      )
    );
  const [f] = await getDb()
    .select({
      calls: sql<number>`count(*)::int`,
      chars: sql<number>`coalesce(sum(${schema.aiUsage.chars}),0)::int`,
      cost: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}),0)::float8`,
      unpriced: sql<number>`count(*) filter (where ${schema.aiUsage.costMicroUsd} is null)::int`,
    })
    .from(schema.aiUsage)
    .where(
      scoped(
        schema.aiUsage.organizationId,
        organizationId,
        gte(schema.aiUsage.createdAt, start),
        lt(schema.aiUsage.createdAt, end),
        eq(schema.aiUsage.provider, "fish")
      )
    );
  const voiceRows = await getDb()
    .select({
      provider: schema.aiUsage.provider,
      stt: sql<number>`count(*) filter (where ${schema.aiUsage.kind} = 'stt')::int`,
      tts: sql<number>`count(*) filter (where ${schema.aiUsage.kind} = 'tts')::int`,
      chars: sql<number>`coalesce(sum(${schema.aiUsage.chars}) filter (where ${schema.aiUsage.kind} = 'tts'),0)::int`,
      cost: sql<number>`coalesce(sum(${schema.aiUsage.costMicroUsd}),0)::float8`,
      unpriced: sql<number>`count(*) filter (where ${schema.aiUsage.costMicroUsd} is null)::int`,
    })
    .from(schema.aiUsage)
    .where(
      scoped(
        schema.aiUsage.organizationId,
        organizationId,
        gte(schema.aiUsage.createdAt, start),
        lt(schema.aiUsage.createdAt, end),
        inArray(schema.aiUsage.kind, ["stt", "tts"]),
        ne(schema.aiUsage.provider, "fish")
      )
    )
    .groupBy(schema.aiUsage.provider);
  const voice: VoiceUsageRow[] = voiceRows.map((v) => ({
    provider: v.provider === "fish" ? "fish" : "openai",
    label: PROVIDER_LABELS[v.provider] ?? v.provider,
    sttCalls: v.stt,
    ttsCalls: v.tts,
    ttsChars: v.chars,
    costUsd: Math.round(v.cost) / 1e6,
    unpricedCalls: v.unpriced,
  }));
  const costUsd = (r?.cost ?? 0) / 1e6;
  const fishUsd = (f?.cost ?? 0) / 1e6;
  const elapsed = Math.max(1, (now.getTime() - start.getTime()) / 86_400_000);
  const days = (end.getTime() - start.getTime()) / 86_400_000;
  return {
    periodStart: start.toISOString(),
    resetsAt: end.toISOString(),
    calls: r?.calls ?? 0,
    inputTokens: r?.inTok ?? 0,
    outputTokens: r?.outTok ?? 0,
    ttsChars: r?.chars ?? 0,
    sttCalls: r?.stt ?? 0,
    costUsd: Math.round(costUsd * 100) / 100,
    unpricedCalls: r?.unpriced ?? 0,
    projectedCostUsd: Math.round((costUsd / elapsed) * days * 100) / 100,
    usdMxnRate: usdMxnRate(),
    voice,
    fish: {
      calls: f?.calls ?? 0,
      chars: f?.chars ?? 0,
      costUsd: Math.round(fishUsd * 100) / 100,
      unpricedCalls: f?.unpriced ?? 0,
      projectedCostUsd: Math.round((fishUsd / elapsed) * days * 100) / 100,
    },
  };
}
