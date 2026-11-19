import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { lineTotalCents, type InvoiceItem } from "@/lib/invoice";
import { formatMoneyCents } from "@/lib/money";
import { MANUAL_PAYMENT_METHOD_LABEL, type ManualPaymentMethod } from "@/lib/payments-summary";
import { createInvoice, getProfile } from "@/server/invoices/service";

/** Concepto del recibo: el link de Stripe no guarda el detalle del cobro. */
const RECEIPT_CONCEPT = "Pago recibido por Stripe";

export function renderReceiptText(input: {
  number: string;
  businessName: string;
  items: InvoiceItem[];
  currency: string;
  totalCents: number;
  paymentMethod: string;
  issueDate: Date;
}): string {
  const money = (c: number) => formatMoneyCents(c, input.currency) ?? String(c / 100);
  const rows = input.items.map(
    (i) => `• ${i.quantity} × ${i.description} — ${money(lineTotalCents(i))}`
  );
  return [
    `*Recibo ${input.number}* — ${input.businessName}`,
    `Fecha: ${input.issueDate.toLocaleDateString("es-MX")}`,
    ...rows,
    `*Total pagado: ${money(input.totalCents)}*`,
    input.paymentMethod ? `Forma de pago: ${input.paymentMethod}` : "",
    "Estado: Pagada ✅",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Emite en el Facturador el recibo de un cobro de Stripe ya confirmado, a
 * nombre del contacto del trato, y devuelve el texto listo para mandar por el
 * chat. Sin IVA desglosado a propósito: el total del recibo es EXACTAMENTE lo
 * que Stripe cobró. Devuelve `null` si el trato o su contacto ya no existen.
 */
export async function issuePaymentReceipt(input: {
  organizationId: string;
  leadId: string;
  amountCents: number;
  currency: string;
  stripePaymentLinkId: string;
  /** «Stripe», «Mercado Pago», «PayPal»: de dónde vino el pago. */
  providerLabel?: string;
}): Promise<{ text: string; number: string } | null> {
  const [row] = await getDb()
    .select({ name: schema.contact.name, phone: schema.contact.phone })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
    .where(scoped(schema.lead.organizationId, input.organizationId, eq(schema.lead.id, input.leadId)));
  if (!row) return null;

  const profile = await getProfile(input.organizationId);
  const issueDate = new Date();
  const items: InvoiceItem[] = [
    { description: RECEIPT_CONCEPT, quantity: 1, unitCents: input.amountCents },
  ];
  const via = input.providerLabel ?? "Stripe";
  const paymentMethod = via === "Stripe" ? "Tarjeta (Stripe)" : `Pago en línea (${via})`;
  const inv = await createInvoice(input.organizationId, {
    docType: "recibo",
    status: "pagada",
    clientName: row.name,
    clientTaxId: "",
    clientEmail: "",
    clientPhone: row.phone ?? "",
    clientAddress: "",
    issueDate,
    dueDate: null,
    currency: input.currency,
    items,
    discountCents: 0,
    taxRateBp: 0,
    paymentMethod,
    paymentInfo: {
      paidAt: issueDate.toISOString().slice(0, 10),
      reference: input.stripePaymentLinkId,
    },
    notes: `Generado automáticamente al confirmarse el pago en ${via} (${input.stripePaymentLinkId}).`,
    createdByUserId: null,
  });

  return {
    number: inv.number,
    text: renderReceiptText({
      number: inv.number,
      businessName: profile.businessName,
      items,
      currency: input.currency,
      totalCents: inv.totalCents,
      paymentMethod,
      issueDate,
    }),
  };
}

/**
 * Recibo de un pago MANUAL (efectivo, transferencia, terminal), si el negocio encendió «Generar un recibo
 * automáticamente al procesarse un pago» (apagado por defecto). Solo lo crea en Recibos, ya pagado y ligado al contacto:
 * no lo manda al chat (se envía desde Recibos si se quiere). Nunca lanza: un fallo aquí no deshace el pago ya apuntado.
 */
export async function issueManualPaymentReceipt(input: {
  organizationId: string;
  userId: string | null;
  contactId: string;
  amountCents: number;
  currency: string;
  method: ManualPaymentMethod;
  paidAt: Date;
  note: string | null;
  paymentId: string;
}): Promise<{ number: string } | null> {
  try {
    const profile = await getProfile(input.organizationId);
    if (!profile.autoReceiptOnPayment) return null;
    const [c] = await getDb()
      .select({ name: schema.contact.name, phone: schema.contact.phone })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)));
    if (!c) return null;
    const methodLabel = MANUAL_PAYMENT_METHOD_LABEL[input.method] ?? input.method;
    const inv = await createInvoice(input.organizationId, {
      docType: "recibo",
      status: "pagada",
      clientName: c.name,
      clientTaxId: "",
      clientEmail: "",
      clientPhone: c.phone ?? "",
      clientAddress: "",
      issueDate: input.paidAt,
      dueDate: null,
      currency: input.currency,
      items: [{ description: input.note?.trim() || "Pago recibido", quantity: 1, unitCents: input.amountCents }],
      discountCents: 0,
      taxRateBp: 0,
      paymentMethod: methodLabel,
      notes: `Generado automáticamente al registrar el pago manual (${input.paymentId}).`,
      createdByUserId: input.userId,
      contactId: input.contactId,
    });
    return { number: inv.number };
  } catch (err) {
    console.error("[pagos] no se pudo emitir el recibo del pago manual:", err);
    return null;
  }
}
