import { describe, expect, it } from "vitest";
import { computeTotals, formatInvoiceNumber } from "@/lib/invoice";

describe("facturador: totales", () => {
  it("suma conceptos, descuenta y aplica IVA sobre lo descontado", () => {
    const t = computeTotals(
      [
        { quantity: 2, unitCents: 50000 },
        { quantity: 1, unitCents: 25050 },
      ],
      10000,
      1600
    );
    expect(t.subtotalCents).toBe(125050);
    expect(t.discountCents).toBe(10000);
    expect(t.taxCents).toBe(Math.round((115050 * 1600) / 10000));
    expect(t.totalCents).toBe(115050 + t.taxCents);
  });

  it("el descuento nunca pasa del subtotal", () => {
    const t = computeTotals([{ quantity: 1, unitCents: 1000 }], 999999, 1600);
    expect(t.discountCents).toBe(1000);
    expect(t.totalCents).toBe(0);
  });

  it("cantidades decimales redondean a centavos enteros", () => {
    expect(computeTotals([{ quantity: 1.5, unitCents: 333 }], 0, 0).totalCents).toBe(500);
  });

  it("numera con prefijo opcional", () => {
    expect(formatInvoiceNumber("FAC", 7)).toBe("FAC-0007");
    expect(formatInvoiceNumber("", 12)).toBe("0012");
  });
});
