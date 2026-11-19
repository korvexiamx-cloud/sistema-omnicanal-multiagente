import { and, asc, count, eq, gte, lt, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { Channel } from "@/lib/channels";
import { pagosEnabled } from "@/server/payments/flag";

/**
 * Métricas de conversión para Reportes. Fuente de verdad: la bitácora
 * append-only `lead_stage_event` (nunca se reescribe, así que "¿cuánto cerré
 * en julio?" siempre tiene la misma respuesta) — jamás el estado actual del
 * pipeline, que solo contesta "¿cómo está HOY?".
 *
 * Las conversaciones del Laboratorio (`conversation.is_test`) no llegan aquí
 * por construcción: sus contactos sintéticos (`upsertTestContact`) nunca
 * adquieren una fila en `lead`, así que `move_stage` del agente no encuentra
 * a quién mover y no escribe evento. Solo el conteo de MENSAJES sí las
 * tocaría directamente — por eso ese conteo filtra `is_test = false` a mano.
 */

type DateRange = { since: Date; until: Date };

type StageFunnelRow = {
  stageId: string;
  name: string;
  kind: "open" | "won" | "lost";
  position: number;
  count: number;
};

type ChannelBreakdownRow = {
  channel: Channel;
  created: number;
  won: number;
  lost: number;
  revenueCents: number;
  /** La moneda predominante del monto sumado; null si nadie capturó montos. */
  currency: string | null;
};

type AgentBreakdownRow = {
  source: "dueno" | "bot" | "sistema" | "migracion";
  won: number;
};

type MessageOriginRow = {
  origin: "ai" | "operator" | "manual" | "template";
  count: number;
};

type PaymentMetrics = {
  linksCreated: number;
  linksPaid: number;
  /** Cobrado efectivamente (links `paid`, por `paidAt` en el rango) — dinero real, no un trato "ganado" sin cobrar. */
  collectedCents: number;
  currency: string | null;
  /** paid / created; null si no se generó ningún link en el rango. */
  paymentRate: number | null;
};

type ReportMetrics = {
  range: { since: string; until: string };
  totals: {
    created: number;
    won: number;
    lost: number;
    /** won / (won + lost); null si aún no hay ningún desenlace en el rango. */
    conversionRate: number | null;
    revenueCents: number;
    currency: string | null;
  };
  /** Distribución ACTUAL del pipeline (no filtra por rango: "¿cómo está hoy?"). */
  funnel: StageFunnelRow[];
  byChannel: ChannelBreakdownRow[];
  byAgent: AgentBreakdownRow[];
  messagesByOrigin: MessageOriginRow[];
  /** null cuando la instancia no tiene Pagos encendido (ADR-001: degrada, no se inventa). */
  payments: PaymentMetrics | null;
};

/**
 * Moneda "predominante" de una suma: la que más veces aparece capturada en el
 * grupo. Con una sola moneda por instancia (el caso normal) es exactamente
 * esa; mezclar monedas en un solo total ya sería un error de captura, no algo
 * que el reporte deba resolver por su cuenta.
 */
function pickCurrency(rows: { currency: string | null }[]): string | null {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (!r.currency) continue;
    counts.set(r.currency, (counts.get(r.currency) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestN = 0;
  for (const [currency, n] of counts) {
    if (n > bestN) {
      best = currency;
      bestN = n;
    }
  }
  return best;
}

export async function getReportMetrics(
  organizationId: string,
  range: DateRange
): Promise<ReportMetrics> {
  const db = getDb();
  const inRange = (col: typeof schema.leadStageEvent.occurredAt) =>
    and(gte(col, range.since), lt(col, range.until));
  // Un lead que sale de «ganado» y vuelve a entrar dentro del rango se cuenta UNA vez (su último ingreso a «ganado»).
  const lastWonOfLead = sql`not exists (select 1 from lead_stage_event e2 where e2.lead_id = ${schema.leadStageEvent.leadId} and e2.to_stage_kind = 'won' and e2.occurred_at > ${schema.leadStageEvent.occurredAt} and e2.occurred_at < ${sql.param(range.until, schema.leadStageEvent.occurredAt)})`;

  const [created, won, lost, funnelRows, channelRows, agentRows, messageRows] =
    await Promise.all([
      db
        .select({ n: count() })
        .from(schema.leadStageEvent)
        .where(
          scoped(
            schema.leadStageEvent.organizationId,
            organizationId,
            sql`${schema.leadStageEvent.fromStageId} is null`,
            inRange(schema.leadStageEvent.occurredAt)
          )
        ),
      db
        .select({ n: count(), currency: schema.lead.currency })
        .from(schema.leadStageEvent)
        .innerJoin(schema.lead, eq(schema.lead.id, schema.leadStageEvent.leadId))
        .where(
          scoped(
            schema.leadStageEvent.organizationId,
            organizationId,
            eq(schema.leadStageEvent.toStageKind, "won"),
            lastWonOfLead,
            inRange(schema.leadStageEvent.occurredAt)
          )
        )
        .groupBy(schema.lead.currency),
      db
        .select({ n: count() })
        .from(schema.leadStageEvent)
        .where(
          scoped(
            schema.leadStageEvent.organizationId,
            organizationId,
            eq(schema.leadStageEvent.toStageKind, "lost"),
            inRange(schema.leadStageEvent.occurredAt)
          )
        ),
      // Funnel: distribución ACTUAL (no depende del rango elegido).
      db
        .select({
          stageId: schema.pipelineStage.id,
          name: schema.pipelineStage.name,
          kind: schema.pipelineStage.kind,
          position: schema.pipelineStage.position,
          n: count(schema.lead.id),
        })
        .from(schema.pipelineStage)
        .leftJoin(schema.lead, eq(schema.lead.stageId, schema.pipelineStage.id))
        .where(scoped(schema.pipelineStage.organizationId, organizationId, eq(schema.pipelineStage.isStaff, false)))
        .groupBy(
          schema.pipelineStage.id,
          schema.pipelineStage.name,
          schema.pipelineStage.kind,
          schema.pipelineStage.position
        )
        .orderBy(asc(schema.pipelineStage.position)),
      // Por canal: created/won/lost + ingresos, vía el contacto del lead.
      db
        .select({
          channel: schema.contact.channel,
          toStageKind: schema.leadStageEvent.toStageKind,
          isCreation: sql<boolean>`${schema.leadStageEvent.fromStageId} is null`,
          n: count(),
          currency: schema.lead.currency,
        })
        .from(schema.leadStageEvent)
        .innerJoin(
          schema.contact,
          eq(schema.contact.id, schema.leadStageEvent.contactId)
        )
        .leftJoin(schema.lead, eq(schema.lead.id, schema.leadStageEvent.leadId))
        .where(
          scoped(
            schema.leadStageEvent.organizationId,
            organizationId,
            inRange(schema.leadStageEvent.occurredAt)
          )
        )
        .groupBy(
          schema.contact.channel,
          schema.leadStageEvent.toStageKind,
          sql`${schema.leadStageEvent.fromStageId} is null`,
          schema.lead.currency
        ),
      // Por agente: quién cerró cada trato ganado (bot = IA, dueno = humano).
      db
        .select({ source: schema.leadStageEvent.source, n: count() })
        .from(schema.leadStageEvent)
        .where(
          scoped(
            schema.leadStageEvent.organizationId,
            organizationId,
            eq(schema.leadStageEvent.toStageKind, "won"),
            inRange(schema.leadStageEvent.occurredAt)
          )
        )
        .groupBy(schema.leadStageEvent.source),
      // Volumen de mensajes salientes por origen — conversaciones reales
      // solamente (jamás el Laboratorio).
      db
        .select({ origin: schema.message.origin, n: count() })
        .from(schema.message)
        .innerJoin(
          schema.conversation,
          eq(schema.conversation.id, schema.message.conversationId)
        )
        .where(
          scoped(
            schema.message.organizationId,
            organizationId,
            eq(schema.message.direction, "out"),
            eq(schema.conversation.isTest, false),
            gte(schema.message.createdAt, range.since),
            lt(schema.message.createdAt, range.until)
          )
        )
        .groupBy(schema.message.origin),
    ]);

  const wonN = won.reduce((acc, r) => acc + r.n, 0);
  const lostN = lost[0]?.n ?? 0;
  const revenueRows = won.filter((r) => r.currency);

  const byChannelMap = new Map<
    Channel,
    { created: number; won: number; lost: number; rows: { currency: string | null }[] }
  >();
  for (const row of channelRows) {
    const entry = byChannelMap.get(row.channel) ?? {
      created: 0,
      won: 0,
      lost: 0,
      rows: [],
    };
    if (row.isCreation) entry.created += row.n;
    if (row.toStageKind === "won") {
      entry.won += row.n;
      entry.rows.push({ currency: row.currency });
    }
    if (row.toStageKind === "lost") entry.lost += row.n;
    byChannelMap.set(row.channel, entry);
  }

  const byChannel: ChannelBreakdownRow[] = Array.from(byChannelMap.entries()).map(
    ([channel, v]) => ({
      channel,
      created: v.created,
      won: v.won,
      lost: v.lost,
      revenueCents: 0, // agregado abajo por separado (requiere sum, no count)
      currency: pickCurrency(v.rows),
    })
  );

  // Ingresos por canal: consulta aparte con SUM (evita mezclar count+sum en
  // el mismo group-by de arriba, que ya agrupa por más columnas de las que
  // el ingreso necesita).
  const revenueByChannel = await db
    .select({
      channel: schema.contact.channel,
      currency: schema.lead.currency,
      // ::float8: sum() de enteros es bigint y postgres-js lo entrega como TEXTO; sumado en JS concatenaba («0»+«40000»).
      cents: sql<number>`coalesce(sum(${schema.lead.amountCents}), 0)::float8`,
    })
    .from(schema.leadStageEvent)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.leadStageEvent.contactId))
    .innerJoin(schema.lead, eq(schema.lead.id, schema.leadStageEvent.leadId))
    .where(
      scoped(
        schema.leadStageEvent.organizationId,
        organizationId,
        eq(schema.leadStageEvent.toStageKind, "won"),
        lastWonOfLead,
        inRange(schema.leadStageEvent.occurredAt)
      )
    )
    .groupBy(schema.contact.channel, schema.lead.currency);
  // Solo se suma la moneda principal del reporte: mezclar pesos con dólares da una cifra sin sentido.
  const reportCurrency = pickCurrency(revenueRows);
  const sameCurrency = revenueByChannel.filter((r) => !reportCurrency || r.currency === reportCurrency);
  const revenueByChannelMap = new Map<string, number>();
  for (const r of sameCurrency) revenueByChannelMap.set(r.channel, (revenueByChannelMap.get(r.channel) ?? 0) + r.cents);
  for (const row of byChannel) {
    row.revenueCents = revenueByChannelMap.get(row.channel) ?? 0;
  }

  const totalRevenueCents = sameCurrency.reduce((acc, r) => acc + r.cents, 0);

  const payments = pagosEnabled()
    ? await getPaymentMetrics(organizationId, range)
    : null;

  return {
    range: { since: range.since.toISOString(), until: range.until.toISOString() },
    totals: {
      created: created[0]?.n ?? 0,
      won: wonN,
      lost: lostN,
      conversionRate: wonN + lostN > 0 ? wonN / (wonN + lostN) : null,
      revenueCents: totalRevenueCents,
      currency: pickCurrency(revenueRows),
    },
    funnel: funnelRows.map((r) => ({
      stageId: r.stageId,
      name: r.name,
      kind: r.kind,
      position: r.position,
      count: r.n,
    })),
    byChannel: byChannel.sort((a, b) => b.created - a.created),
    byAgent: agentRows.map((r) => ({ source: r.source, won: r.n })),
    messagesByOrigin: messageRows.map((r) => ({ origin: r.origin, count: r.n })),
    payments,
  };
}

/**
 * Cobros reales vía links de pago (Stripe): distinto de `totals.revenueCents`
 * (que cuenta el MONTO DEL TRATO al pasar a "ganado", se haya cobrado o no).
 * `linksCreated` cuenta por `createdAt`; `linksPaid`/`collectedCents` por
 * `paidAt` — un link creado el día 29 y pagado el 2 del mes siguiente cuenta
 * como pagado en el rango que incluye el día 2, no el 29.
 */
async function getPaymentMetrics(
  organizationId: string,
  range: DateRange
): Promise<PaymentMetrics> {
  const db = getDb();
  const [createdRows, paidRows] = await Promise.all([
    db
      .select({ n: count() })
      .from(schema.paymentLink)
      .where(
        scoped(
          schema.paymentLink.organizationId,
          organizationId,
          gte(schema.paymentLink.createdAt, range.since),
          lt(schema.paymentLink.createdAt, range.until),
          ne(schema.paymentLink.status, "cancelled")
        )
      ),
    db
      .select({
        n: count(),
        cents: sql<number>`coalesce(sum(${schema.paymentLink.amountCents}), 0)::float8`,
        currency: schema.paymentLink.currency,
      })
      .from(schema.paymentLink)
      .where(
        scoped(
          schema.paymentLink.organizationId,
          organizationId,
          eq(schema.paymentLink.status, "paid"),
          sql`${schema.paymentLink.paidAt} is not null`,
          gte(schema.paymentLink.paidAt, range.since),
          lt(schema.paymentLink.paidAt, range.until)
        )
      )
      .groupBy(schema.paymentLink.currency),
  ]);

  const linksCreated = createdRows[0]?.n ?? 0;
  const linksPaid = paidRows.reduce((acc, r) => acc + r.n, 0);
  const collectedCents = paidRows.reduce((acc, r) => acc + r.cents, 0);

  return {
    linksCreated,
    linksPaid,
    collectedCents,
    currency: pickCurrency(paidRows),
    paymentRate: linksCreated > 0 ? linksPaid / linksCreated : null,
  };
}
