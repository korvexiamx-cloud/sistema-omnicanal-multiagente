import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/** Contabilidad del operador: cobros de Stripe confirmados y meses de consumo de IA ya pagados. */

export type StripePaymentRow = { ref: string; orgName: string; planName: string | null; amountCents: number; currency: string; paidAt: string };

export async function recentStripePayments(limit = 25): Promise<StripePaymentRow[]> {
  const rows = await getDb()
    .select()
    .from(schema.stripePayment)
    .where(eq(schema.stripePayment.hidden, false))
    .orderBy(desc(schema.stripePayment.paidAt))
    .limit(limit);
  return rows.map((r) => ({ ref: r.ref, orgName: r.orgName, planName: r.planName, amountCents: r.amountCents, currency: r.currency, paidAt: r.paidAt.toISOString() }));
}

/**
 * «Elimina» un pago de Contabilidad (p. ej. uno de prueba). Solo lo oculta: no reembolsa nada, no toca el plan del
 * cliente y no puede volver a registrarse. false si no existe o ya estaba oculto.
 */
export async function hideStripePayment(ref: string): Promise<boolean> {
  const rows = await getDb()
    .update(schema.stripePayment)
    .set({ hidden: true })
    .where(and(eq(schema.stripePayment.ref, ref), eq(schema.stripePayment.hidden, false)))
    .returning({ ref: schema.stripePayment.ref });
  return rows.length > 0;
}

export type CurrencyTotals = { currency: string; monthCents: number; allCents: number; count: number };

/** Totales cobrados POR MONEDA: sumar pesos con dólares daría una cifra sin sentido. */
export async function stripeTotalsByCurrency(now = new Date()): Promise<CurrencyTotals[]> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const p = schema.stripePayment;
  const rows = await getDb()
    .select({
      currency: p.currency,
      month: sql<number>`coalesce(sum(case when ${p.paidAt} >= ${monthStart.toISOString()} then ${p.amountCents} else 0 end), 0)::float8`,
      all: sql<number>`coalesce(sum(${p.amountCents}), 0)::float8`,
      count: sql<number>`count(*)::int`,
    })
    .from(p)
    .where(eq(p.hidden, false))
    .groupBy(p.currency)
    .orderBy(desc(sql`coalesce(sum(${p.amountCents}), 0)`));
  return rows.map((r) => ({ currency: r.currency.toUpperCase(), monthCents: r.month, allCents: r.all, count: r.count }));
}

export type ClientPaymentsRow = { orgId: string; orgName: string; currency: string; payments: number; totalCents: number; lastPaidAt: string };

/** Lo que ha pagado cada cliente (por moneda), del que más ha pagado al que menos. */
export async function stripePaymentsByClient(): Promise<ClientPaymentsRow[]> {
  const p = schema.stripePayment;
  const rows = await getDb()
    .select({
      orgId: p.organizationId,
      orgName: sql<string>`max(${p.orgName})`,
      currency: p.currency,
      payments: sql<number>`count(*)::int`,
      total: sql<number>`sum(${p.amountCents})::float8`,
      last: sql<Date>`max(${p.paidAt})`,
    })
    .from(p)
    .where(eq(p.hidden, false))
    .groupBy(p.organizationId, p.currency)
    .orderBy(desc(sql`sum(${p.amountCents})`));
  return rows.map((r) => ({ orgId: r.orgId, orgName: r.orgName, currency: r.currency, payments: r.payments, totalCents: r.total, lastPaidAt: new Date(r.last).toISOString() }));
}

/** Meses (YYYY-MM) de consumo de IA y voz que cada cliente ya pagó, como «org|mes». */
export async function listAiPaid(): Promise<Set<string>> {
  const rows = await getDb().select().from(schema.aiPaid);
  return new Set(rows.map((r) => `${r.organizationId}|${r.month}`));
}

/** Marca o desmarca que un cliente ya pagó el consumo de un mes. `paid` = el estado ACTUAL (se invierte). */
export async function toggleAiPaid(organizationId: string, month: string, paid: boolean): Promise<void> {
  if (!/^\d{4}-\d{2}$/.test(month)) return;
  const db = getDb();
  if (paid) {
    await db.delete(schema.aiPaid).where(and(eq(schema.aiPaid.organizationId, organizationId), eq(schema.aiPaid.month, month)));
  } else {
    await db.insert(schema.aiPaid).values({ organizationId, month }).onConflictDoNothing();
  }
}
