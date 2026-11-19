import { notifyPaymentReceived } from "@/server/notify/events";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { MAX_PAID_AT_AHEAD_MS, type ManualPaymentMethod } from "@/lib/payments-summary";
import { formatMoneyCents } from "@/lib/money";
import { logAudit } from "@/server/audit/log";
import { getBranding } from "@/server/branding";
import { issueManualPaymentReceipt } from "@/server/invoices/receipt";

/**
 * Pagos manuales (efectivo, transferencia, terminal…): se registran a mano y viven aparte de los links de Stripe
 * (`payment_link` es de Stripe de punta a punta: link, id de Stripe, estado). Aparecen junto a ellos en Pagos y suman
 * en «Cobrado». No mueven al contacto de etapa ni disparan nada hacia afuera: registrar un pago es llevar la cuenta.
 */
export type ManualPaymentRow = {
  id: string;
  contactId: string;
  contactName: string;
  contactPhone: string | null;
  amountCents: number;
  currency: string;
  method: ManualPaymentMethod;
  paidAt: string;
  note: string | null;
  /** Servicio del historial al que corresponde, si se ligó. */
  concept: string | null;
  createdAt: string;
};

export async function listManualPayments(organizationId: string): Promise<ManualPaymentRow[]> {
  const rows = await getDb()
    .select({
      id: schema.manualPayment.id,
      contactId: schema.contact.id,
      contactName: schema.contact.name,
      contactPhone: schema.contact.phone,
      amountCents: schema.manualPayment.amountCents,
      currency: schema.manualPayment.currency,
      method: schema.manualPayment.method,
      paidAt: schema.manualPayment.paidAt,
      note: schema.manualPayment.note,
      concept: schema.leadItem.concept,
      createdAt: schema.manualPayment.createdAt,
    })
    .from(schema.manualPayment)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.manualPayment.contactId))
    .leftJoin(schema.leadItem, eq(schema.leadItem.id, schema.manualPayment.leadItemId))
    .where(scoped(schema.manualPayment.organizationId, organizationId))
    .orderBy(desc(schema.manualPayment.paidAt));
  return rows.map((r) => ({
    ...r,
    method: r.method as ManualPaymentMethod,
    paidAt: r.paidAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  }));
}

type CreateManualPaymentResult =
  | { ok: true; id: string }
  | { ok: false; error: "contact_not_found" | "item_not_found" | "future_date" };

export async function createManualPayment(input: {
  organizationId: string;
  userId: string | null;
  contactId: string;
  amountCents: number;
  method: ManualPaymentMethod;
  /** Cuándo se cobró; sin fecha, ahora. */
  paidAt?: Date;
  note?: string | null;
  /** Servicio del historial del contacto al que corresponde (opcional). */
  leadItemId?: string | null;
  now?: Date;
}): Promise<CreateManualPaymentResult> {
  const db = getDb();
  const now = input.now ?? new Date();
  const paidAt = input.paidAt ?? now;
  if (paidAt.getTime() > now.getTime() + MAX_PAID_AT_AHEAD_MS) return { ok: false, error: "future_date" };

  const contact = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)))
    .limit(1);
  if (!contact[0]) return { ok: false, error: "contact_not_found" };

  if (input.leadItemId) {
    const item = await db
      .select({ contactId: schema.leadItem.contactId })
      .from(schema.leadItem)
      .where(scoped(schema.leadItem.organizationId, input.organizationId, eq(schema.leadItem.id, input.leadItemId)))
      .limit(1);
    // El servicio debe ser de ESTE contacto: ligar el pago de uno al servicio de otro mezclaría cuentas.
    if (!item[0] || item[0].contactId !== input.contactId) return { ok: false, error: "item_not_found" };
  }

  const id = newId("manualPayment");
  const currency = (await getBranding(input.organizationId)).currency;
  await db.insert(schema.manualPayment).values({
    id,
    organizationId: input.organizationId,
    contactId: input.contactId,
    leadItemId: input.leadItemId ?? null,
    amountCents: input.amountCents,
    currency,
    method: input.method,
    paidAt,
    note: input.note?.trim() ? input.note.trim().slice(0, 500) : null,
    createdByUserId: input.userId,
  });
  await logAudit({
    organizationId: input.organizationId,
    actor: input.userId ? { userId: input.userId } : null,
    action: "manual_payment.created",
    entityType: "contact",
    entityId: input.contactId,
    metadata: { amount: formatMoneyCents(input.amountCents, currency), method: input.method },
  });
  void notifyPaymentReceived(input.organizationId, {
    contactId: input.contactId,
    amountText: formatMoneyCents(input.amountCents, currency) ?? "un monto",
    how: "manual",
  });
  // Recibo automático (opcional, apagado por defecto): best-effort, el pago ya quedó apuntado.
  await issueManualPaymentReceipt({
    organizationId: input.organizationId,
    userId: input.userId,
    contactId: input.contactId,
    amountCents: input.amountCents,
    currency,
    method: input.method,
    paidAt,
    note: input.note?.trim() || null,
    paymentId: id,
  });
  return { ok: true, id };
}

export async function deleteManualPayment(organizationId: string, id: string): Promise<boolean> {
  const deleted = await getDb()
    .delete(schema.manualPayment)
    .where(scoped(schema.manualPayment.organizationId, organizationId, eq(schema.manualPayment.id, id)))
    .returning({ id: schema.manualPayment.id });
  return deleted.length > 0;
}
