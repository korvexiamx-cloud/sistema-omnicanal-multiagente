import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { Channel } from "@/lib/channels";
import type { StageTotals } from "@/lib/pipeline-totals";

/**
 * Totales por etapa en UNA consulta agregada. Fuente única: el tablero del
 * pipeline y la tarjeta «Pipeline abierto» del dashboard salen de aquí, así
 * que coinciden por construcción. Suma solo lo que está en la moneda del
 * negocio (sin convertir: sería inventar un tipo de cambio) y cuenta aparte
 * lo que queda fuera. Dinero en centavos enteros; `sum` de Postgres no pasa
 * por coma flotante.
 */
export async function getStageTotals(
  organizationId: string,
  businessCurrency: string,
  opts: { channel?: Channel } = {}
): Promise<StageTotals[]> {
  const l = schema.lead;
  const s = schema.pipelineStage;
  const sumableSql = sql`${l.amountCents} is not null and coalesce(${l.currency}, ${businessCurrency}) = ${businessCurrency}`;

  const rows = await getDb()
    .select({
      stageId: s.id,
      kind: s.kind,
      isStaff: s.isStaff,
      count: sql<number>`count(${l.id})`,
      totalCents: sql<number>`coalesce(sum(${l.amountCents}) filter (where ${sumableSql}), 0)`,
      withoutAmount: sql<number>`count(${l.id}) filter (where ${l.amountCents} is null)`,
      otherCurrency: sql<number>`count(${l.id}) filter (where ${l.amountCents} is not null and not (${sumableSql}))`,
    })
    .from(s)
    // El filtro de canal va en el JOIN: una etapa sin tratos de ese canal sigue apareciendo en 0.
    .leftJoin(
      l,
      opts.channel
        ? sql`${l.stageId} = ${s.id} and ${l.contactId} in (select id from ${schema.contact} where ${schema.contact.channel} = ${opts.channel})`
        : eq(l.stageId, s.id)
    )
    .where(scoped(s.organizationId, organizationId))
    .groupBy(s.id, s.kind, s.isStaff, s.position)
    .orderBy(s.position);

  return rows.map((r) => ({
    stageId: r.stageId,
    kind: r.kind,
    isStaff: r.isStaff,
    count: Number(r.count),
    totalCents: Number(r.totalCents),
    withoutAmount: Number(r.withoutAmount),
    otherCurrency: Number(r.otherCurrency),
  }));
}
