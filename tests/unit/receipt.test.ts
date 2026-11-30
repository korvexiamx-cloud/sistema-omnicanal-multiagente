import { describe, expect, it } from "vitest";
import { renderReceiptText } from "@/server/invoices/receipt";

describe("renderReceiptText", () => {
  const base = {
    number: "REC-0007",
    businessName: "Sistema Omnicanal",
    items: [{ description: "Pago recibido por Stripe", quantity: 1, unitCents: 300000 }],
    currency: "MXN",
    totalCents: 300000,
    paymentMethod: "Tarjeta (Stripe)",
    issueDate: new Date("2026-10-03T12:00:00Z"),
  };

  it("arma el recibo con folio, concepto, total y estado pagado", () => {
    const text = renderReceiptText(base);
    expect(text).toContain("*Recibo REC-0007* — Sistema Omnicanal");
    expect(text).toContain("Pago recibido por Stripe");
    expect(text).toContain("*Total pagado: $3,000.00*");
    expect(text).toContain("Forma de pago: Tarjeta (Stripe)");
    expect(text).toContain("Estado: Pagada ✅");
  });

  it("omite la forma de pago si no hay", () => {
    expect(renderReceiptText({ ...base, paymentMethod: "" })).not.toContain("Forma de pago");
  });
});
