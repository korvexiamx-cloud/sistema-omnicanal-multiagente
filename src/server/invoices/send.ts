import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  computeTotals,
  INVOICE_DOC_LABEL,
  INVOICE_STATUS_LABEL,
  lineTotalCents,
  type InvoiceDto,
} from "@/lib/invoice";
import { formatMoneyCents } from "@/lib/money";
import { SendError, sendMediaMessage, sendText } from "@/server/inbox/send";
import { dueLabel, invoicePdfFileName, renderInvoicePdf } from "@/lib/invoice-pdf";
import { loadInvoicePdfAssets } from "@/server/invoices/pdf-assets";

/** Texto del documento para mandarlo por el chat (cualquier tipo). */
export function renderInvoiceText(inv: InvoiceDto, intro?: string): string {
  const money = (c: number) => formatMoneyCents(c, inv.currency) ?? String(c / 100);
  const label = INVOICE_DOC_LABEL[inv.docType];
  const totals = computeTotals(inv.items, inv.discountCents, inv.taxRateBp);
  const rows = inv.items.map(
    (i) => `• ${i.quantity} × ${i.description} — ${money(lineTotalCents(i))}`
  );
  const isReceipt = inv.docType === "recibo";
  return [
    intro?.trim(),
    `*${label} ${inv.number}* — ${inv.issuer.businessName}`,
    `Cliente: ${inv.clientName}`,
    `Fecha: ${new Date(inv.issueDate).toLocaleDateString("es-MX")}`,
    ...rows,
    totals.discountCents > 0 ? `Descuento: -${money(totals.discountCents)}` : "",
    inv.taxRateBp > 0
      ? `Subtotal: ${money(totals.subtotalCents)}\nIVA (${inv.taxRateBp / 100}%): ${money(totals.taxCents)}`
      : "",
    `*${isReceipt && inv.status === "pagada" ? "Total pagado" : "Total"}: ${money(totals.totalCents)}*`,
    inv.paymentMethod ? `Forma de pago: ${inv.paymentMethod}` : "",
    inv.dueDate && inv.status === "pendiente"
      ? `${dueLabel(inv.docType)}: ${new Date(inv.dueDate).toLocaleDateString("es-MX")}`
      : "",
    `Estado: ${INVOICE_STATUS_LABEL[inv.status]}${inv.status === "pagada" ? " ✅" : ""}`,
    inv.status === "pendiente" && inv.issuer.paymentInstructions.trim()
      ? `Para pagar:\n${inv.issuer.paymentInstructions.trim()}`
      : "",
    inv.issuer.footerNote.trim(),
  ]
    .filter(Boolean)
    .join("\n");
}

const lastDigits = (v: string, n = 10) => v.replace(/\D/g, "").slice(-n);

/**
 * A qué contacto se le manda: el ligado al emitir; en documentos viejos, por
 * teléfono y, si no, por nombre exacto SOLO si hay uno solo (jamás se adivina
 * entre homónimos: un recibo a la persona equivocada es un problema de datos).
 */
async function resolveContactId(
  organizationId: string,
  inv: InvoiceDto
): Promise<string | null> {
  if (inv.contactId) return inv.contactId;
  const db = getDb();

  const tail = lastDigits(inv.clientPhone);
  if (tail.length >= 8) {
    const byPhone = await db
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(
        scoped(
          schema.contact.organizationId,
          organizationId,
          sql`regexp_replace(${schema.contact.phone}, '[^0-9]', '', 'g') like ${"%" + tail}`
        )
      )
      .limit(2);
    if (byPhone.length === 1) return byPhone[0]!.id;
  }

  const byName = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        sql`lower(${schema.contact.name}) = ${inv.clientName.trim().toLowerCase()}`
      )
    )
    .limit(2);
  return byName.length === 1 ? byName[0]!.id : null;
}

type SendInvoiceResult =
  | { ok: true; channel: string }
  | {
      ok: false;
      error: "not_found" | "cancelled" | "no_contact" | "no_conversation" | "send_failed";
      detail?: string;
      sendCode?: SendError["code"];
    };

/** Manda el documento por la conversación más reciente (real, no de prueba) del cliente. */
export async function sendInvoiceToChat(input: {
  organizationId: string;
  invoice: InvoiceDto | null;
  userId: string | null;
  /** «pdf» manda el documento como archivo PDF con un pie corto; «text» (por defecto) lo manda como mensaje. */
  format?: "text" | "pdf";
}): Promise<SendInvoiceResult> {
  const inv = input.invoice;
  if (!inv) return { ok: false, error: "not_found" };
  if (inv.status === "cancelada") return { ok: false, error: "cancelled" };

  const contactId = await resolveContactId(input.organizationId, inv);
  if (!contactId) return { ok: false, error: "no_contact" };

  const [conv] = await getDb()
    .select({ id: schema.conversation.id, channel: schema.conversation.channel })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, input.organizationId),
        eq(schema.conversation.contactId, contactId),
        eq(schema.conversation.isTest, false)
      )
    )
    .orderBy(desc(sql`coalesce(${schema.conversation.lastMessageAt}, ${schema.conversation.id})`))
    .limit(1);
  if (!conv) return { ok: false, error: "no_conversation" };

  try {
    if (input.format === "pdf") {
      const totals = computeTotals(inv.items, inv.discountCents, inv.taxRateBp);
      const total = formatMoneyCents(totals.totalCents, inv.currency) ?? String(totals.totalCents / 100);
      const caption = [
        `${INVOICE_DOC_LABEL[inv.docType]} ${inv.number} — ${inv.issuer.businessName}`,
        `Total: ${total}`,
        inv.dueDate && inv.status === "pendiente"
          ? `${dueLabel(inv.docType)}: ${new Date(inv.dueDate).toLocaleDateString("es-MX")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      await sendMediaMessage({
        conversationId: conv.id,
        organizationId: input.organizationId,
        sentByUserId: input.userId,
        file: {
          data: renderInvoicePdf(inv, await loadInvoicePdfAssets(input.organizationId, inv)),
          mimeType: "application/pdf",
          fileName: invoicePdfFileName(inv),
        },
        caption,
      });
      return { ok: true, channel: conv.channel };
    }
    await sendText({
      conversationId: conv.id,
      organizationId: input.organizationId,
      text: renderInvoiceText(inv),
      sentByUserId: input.userId,
    });
    return { ok: true, channel: conv.channel };
  } catch (err) {
    if (err instanceof SendError) {
      return { ok: false, error: "send_failed", detail: err.message, sendCode: err.code };
    }
    throw err;
  }
}
