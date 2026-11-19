import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

type PaymentLinkRow = {
  id: string;
  leadId: string;
  contactId: string;
  contactName: string;
  contactPhone: string | null;
  stageName: string;
  amountCents: number;
  currency: string;
  status: "created" | "paid" | "cancelled";
  url: string;
  createdAt: string;
  paidAt: string | null;
};

/** Registro de pagos (Ajustes → Pagos aparte no alcanza: esto es el historial). */
export async function listPaymentLinks(
  organizationId: string
): Promise<PaymentLinkRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.paymentLink.id,
      leadId: schema.paymentLink.leadId,
      contactId: schema.contact.id,
      contactName: schema.contact.name,
      contactPhone: schema.contact.phone,
      stageName: schema.pipelineStage.name,
      amountCents: schema.paymentLink.amountCents,
      currency: schema.paymentLink.currency,
      status: schema.paymentLink.status,
      url: schema.paymentLink.url,
      createdAt: schema.paymentLink.createdAt,
      paidAt: schema.paymentLink.paidAt,
    })
    .from(schema.paymentLink)
    .innerJoin(schema.lead, eq(schema.lead.id, schema.paymentLink.leadId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
    .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
    .where(scoped(schema.paymentLink.organizationId, organizationId))
    .orderBy(desc(schema.paymentLink.createdAt));

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    paidAt: r.paidAt ? r.paidAt.toISOString() : null,
  }));
}
