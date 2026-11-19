import { count, eq, gte, sql, sum } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { summarizeOpen } from "@/lib/pipeline-totals";
import { getSettings } from "@/server/agenda/settings";
import { getBranding } from "@/server/branding";
import { getStageTotals } from "@/server/leads/totals";
import type { Channel } from "@/lib/channels";

/**
 * Dashboard: agregados de solo lectura calculados en SQL (jamás se traen
 * mensajes al cliente). Las conversaciones del Laboratorio (`is_test`) se
 * excluyen siempre.
 *
 * IA vs humano — campos usados:
 *  - `message.origin` ('ai' | 'operator' | 'manual' | 'template') en salientes.
 *  - `conversation.handoff_at` / `handoff_reason`: 'manual_reply' = una persona
 *    respondió desde el teléfono (handoff MANUAL); cliente/modelo/error/ventana/
 *    hostilidad = la IA escaló sola (handoff AUTOMÁTICO).
 * Una conversación está "atendida por IA" si tiene al menos una respuesta de la
 * IA, ninguna de una persona (operator/manual) y no tuvo handoff.
 */

type DashboardDays = 7 | 30;

type DashboardMetrics = {
  channel: Channel | "all";
  days: DashboardDays;
  conversations: { total: number; unread: number };
  clients: { active: number; deals: number };
  unanswered: number;
  ai: { aiHandled: number; handled: number; pct: number | null };
  pipeline: { openCents: number; openDeals: number; currency: string };
  handoffs: { manual: number; automatic: number };
  sales: { collectedCents: number; payments: number };
  daily: { date: string; count: number }[];
  /** Zona horaria del negocio (Ajustes → Agenda): con ella se cuentan los días y la hora del mapa de calor. */
  timezone: string;
  heatmap: { total: number; cells: number[][]; peak: { dow: number; hour: number; count: number } | null };
};

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { at: number; value: DashboardMetrics }>();

/** Fecha/hora local del negocio a partir de un timestamp guardado en UTC. */
const localIn = (tz: string) => (col: unknown) =>
  sql`((${col} at time zone 'UTC') at time zone ${tz})`;

export async function getDashboardMetrics(
  organizationId: string,
  channel: Channel | "all",
  days: DashboardDays
): Promise<DashboardMetrics> {
  const key = `${organizationId}:${channel}:${days}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const db = getDb();
  const { currency: businessCurrency } = await getBranding(organizationId);
  // Cada negocio vive en su zona horaria (la de su agenda): no se asume Tijuana.
  const timezone = (await getSettings(organizationId).catch(() => null))?.timezone || "America/Mexico_City";
  const local = localIn(timezone);
  const c = schema.conversation;
  const m = schema.message;
  const now = Date.now();
  const since = new Date(now - days * 86_400_000);
  const since30 = new Date(now - 30 * 86_400_000);
  const since90 = new Date(now - 90 * 86_400_000);

  const convChannel = channel === "all" ? undefined : eq(c.channel, channel);
  const contactChannel = channel === "all" ? undefined : eq(schema.contact.channel, channel);
  const realConv = (...extra: (ReturnType<typeof sql> | undefined)[]) =>
    scoped(c.organizationId, organizationId, eq(c.isTest, false), convChannel, ...extra);

  const outboundFrom = (origins: string) =>
    sql`exists (select 1 from ${m} where ${m.conversationId} = ${c.id} and ${m.direction} = 'out' and ${m.origin} in ${sql.raw(origins)})`;
  const aiOut = outboundFrom("('ai')");
  const humanOut = outboundFrom("('operator','manual')");

  const [
    convRows,
    unansweredRows,
    activeClientRows,
    dealRows,
    aiRows,
    pipelineRows,
    handoffRows,
    linkPaidRows,
    manualPaidRows,
    dailyRows,
    heatRows,
  ] = await Promise.all([
    db
      .select({
        total: count(),
        unread: sql<number>`count(*) filter (where ${c.unreadCount} > 0)`,
      })
      .from(c)
      .where(realConv()),
    db
      .select({ n: count() })
      .from(c)
      .where(
        realConv(
          sql`${c.lastInboundAt} is not null`,
          sql`(${c.lastOutboundAt} is null or ${c.lastInboundAt} > ${c.lastOutboundAt})`
        )
      ),
    // Cliente activo = contacto con actividad en la conversación en 30 días.
    db
      .select({ n: sql<number>`count(distinct ${c.contactId})` })
      .from(c)
      .where(realConv(gte(c.lastMessageAt, since30))),
    db
      .select({ n: count() })
      .from(schema.lead)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
      .where(scoped(schema.lead.organizationId, organizationId, contactChannel)),
    db
      .select({
        handled: sql<number>`count(*) filter (where ${aiOut} or ${humanOut})`,
        aiHandled: sql<number>`count(*) filter (where ${aiOut} and not ${humanOut} and ${c.handoffAt} is null)`,
      })
      .from(c)
      .where(realConv(gte(c.lastMessageAt, since))),
    // Pipeline abierto: misma fuente que el tablero del pipeline (etapas `open`,
    // sin Cliente=won ni Perdido=lost), para que los números coincidan.
    getStageTotals(organizationId, businessCurrency, channel === "all" ? {} : { channel }),
    db
      .select({
        manual: sql<number>`count(*) filter (where ${c.handoffReason} = 'manual_reply')`,
        automatic: sql<number>`count(*) filter (where ${c.handoffReason} is not null and ${c.handoffReason} <> 'manual_reply')`,
      })
      .from(c)
      .where(realConv(gte(c.handoffAt, since))),
    // Ventas cobradas: pagos reales de los últimos 30 días en la moneda del negocio — links de Stripe pagados y pagos
    // manuales (efectivo, transferencia, terminal). Con filtro de canal solo cuentan los de contactos de ese canal.
    db
      .select({ cents: sum(schema.paymentLink.amountCents), n: count() })
      .from(schema.paymentLink)
      .innerJoin(schema.conversation, eq(schema.conversation.id, schema.paymentLink.conversationId))
      .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
      .where(
        scoped(
          schema.paymentLink.organizationId,
          organizationId,
          eq(schema.paymentLink.status, "paid"),
          eq(schema.paymentLink.currency, businessCurrency),
          gte(schema.paymentLink.paidAt, since30),
          contactChannel
        )
      ),
    db
      .select({ cents: sum(schema.manualPayment.amountCents), n: count() })
      .from(schema.manualPayment)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.manualPayment.contactId))
      .where(
        scoped(
          schema.manualPayment.organizationId,
          organizationId,
          eq(schema.manualPayment.currency, businessCurrency),
          gte(schema.manualPayment.paidAt, since30),
          contactChannel
        )
      ),
    // Conversaciones con al menos un mensaje ese día (hora local).
    db
      .select({
        day: sql<string>`to_char(${local(m.createdAt)}, 'YYYY-MM-DD')`,
        n: sql<number>`count(distinct ${m.conversationId})`,
      })
      .from(m)
      .innerJoin(c, eq(c.id, m.conversationId))
      .where(
        scoped(
          m.organizationId,
          organizationId,
          eq(c.isTest, false),
          convChannel,
          gte(m.createdAt, new Date(now - (days + 1) * 86_400_000))
        )
      )
      .groupBy(sql`1`),
    // Mapa de calor: entrantes de 90 días por día de la semana y hora local.
    db
      .select({
        dow: sql<number>`extract(dow from ${local(m.createdAt)})::int`,
        hour: sql<number>`extract(hour from ${local(m.createdAt)})::int`,
        n: count(),
      })
      .from(m)
      .innerJoin(c, eq(c.id, m.conversationId))
      .where(
        scoped(
          m.organizationId,
          organizationId,
          eq(m.direction, "in"),
          eq(c.isTest, false),
          convChannel,
          gte(m.createdAt, since90)
        )
      )
      .groupBy(sql`1`, sql`2`),
  ]);

  // Serie diaria: rellena días sin mensajes con 0, en hora local del negocio.
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: timezone });
  const byDay = new Map(dailyRows.map((r) => [r.day, Number(r.n)]));
  const daily: DashboardMetrics["daily"] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = fmt.format(new Date(now - i * 86_400_000));
    daily.push({ date, count: byDay.get(date) ?? 0 });
  }

  // Cuadrícula 7 (dom=0…sáb=6) x 24.
  const cells = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  let heatTotal = 0;
  let peak: DashboardMetrics["heatmap"]["peak"] = null;
  for (const r of heatRows) {
    const n = Number(r.n);
    const row = cells[r.dow];
    if (!row) continue;
    row[r.hour] = n;
    heatTotal += n;
    if (!peak || n > peak.count) peak = { dow: r.dow, hour: r.hour, count: n };
  }

  const handled = Number(aiRows[0]?.handled ?? 0);
  const aiHandled = Number(aiRows[0]?.aiHandled ?? 0);

  const value: DashboardMetrics = {
    channel,
    days,
    conversations: {
      total: Number(convRows[0]?.total ?? 0),
      unread: Number(convRows[0]?.unread ?? 0),
    },
    clients: {
      active: Number(activeClientRows[0]?.n ?? 0),
      deals: Number(dealRows[0]?.n ?? 0),
    },
    unanswered: Number(unansweredRows[0]?.n ?? 0),
    ai: { aiHandled, handled, pct: handled > 0 ? Math.round((aiHandled / handled) * 100) : null },
    pipeline: {
      openCents: summarizeOpen(pipelineRows).cents,
      openDeals: summarizeOpen(pipelineRows).deals,
      currency: businessCurrency,
    },
    handoffs: {
      manual: Number(handoffRows[0]?.manual ?? 0),
      automatic: Number(handoffRows[0]?.automatic ?? 0),
    },
    sales: {
      collectedCents: Number(linkPaidRows[0]?.cents ?? 0) + Number(manualPaidRows[0]?.cents ?? 0),
      payments: Number(linkPaidRows[0]?.n ?? 0) + Number(manualPaidRows[0]?.n ?? 0),
    },
    daily,
    timezone,
    heatmap: { total: heatTotal, cells, peak },
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}
