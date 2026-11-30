import { describe, expect, it } from "vitest";
import type { InvoiceDto } from "@/lib/invoice";
import { renderInvoiceText } from "@/server/invoices/send";

const base: InvoiceDto = {
  id: "inv_1",
  folio: 2,
  number: "OCRM-0002",
  docType: "recibo",
  status: "pagada",
  clientName: "Mario Mendoza",
  clientTaxId: "",
  clientEmail: "",
  clientPhone: "",
  clientAddress: "",
  issueDate: "2026-10-03T12:00:00.000Z",
  dueDate: null,
  currency: "MXN",
  items: [{ description: "Agente de IA + CRM multicanal", quantity: 1, unitCents: 150000 }],
  images: [],
  discountCents: 0,
  taxRateBp: 1600,
  subtotalCents: 150000,
  taxCents: 24000,
  totalCents: 174000,
  paymentMethod: "Tarjeta",
  notes: "",
  issuer: {
    businessName: "Sistema Omnicanal",
    legalName: "",
    taxId: "",
    address: "",
    phone: "",
    email: "",
    website: "",
    accentColor: "#0d5bff",
    paymentInstructions: "Transferencia a la cuenta 123",
    footerNote: "Gracias por tu preferencia",
  },
  contactId: null,
  responsibleUserId: null,
  paymentInfo: null,
  createdAt: "2026-10-03T12:00:00.000Z",
};

describe("renderInvoiceText", () => {
  it("arma un recibo pagado con IVA desglosado y total pagado", () => {
    const t = renderInvoiceText(base);
    expect(t).toContain("*Recibo OCRM-0002* — Sistema Omnicanal");
    expect(t).toContain("Cliente: Mario Mendoza");
    expect(t).toContain("Agente de IA + CRM multicanal");
    expect(t).toContain("IVA (16%)");
    expect(t).toContain("*Total pagado: $1,740.00*");
    expect(t).toContain("Estado: Pagada ✅");
    expect(t).not.toContain("Para pagar");
  });

  it("una cotización pendiente trae instrucciones de pago y vencimiento", () => {
    const t = renderInvoiceText({
      ...base,
      docType: "cotizacion",
      status: "pendiente",
      dueDate: "2026-10-18T12:00:00.000Z",
    });
    expect(t).toContain("*Cotización OCRM-0002*");
    expect(t).toContain("*Total: $1,740.00*");
    expect(t).toContain("Válida hasta:");
    expect(t).toContain("Para pagar:\nTransferencia a la cuenta 123");
  });
});
