import { describe, expect, it } from "vitest";
import {
  EMPTY_RECEIPT_OPTIONS,
  parsePaymentInfo,
  parseReceiptOptions,
  paymentSummaryRows,
} from "@/lib/receipt-options";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const formatDay = (iso: string) => iso.slice(0, 10);

const base = {
  docType: "recibo" as const,
  status: "pagada" as const,
  totalCents: 100_000,
  paymentMethod: "Transferencia",
  paymentInfo: null,
  options: { ...EMPTY_RECEIPT_OPTIONS, showPaymentSummary: true },
  issueDateIso: "2026-10-09T10:00:00.000Z",
  money,
  formatDay,
};

describe("resumen completo del pago", () => {
  it("todo arranca vacío y apagado: un negocio que no llena nada no ve cambios", () => {
    expect(parseReceiptOptions(null)).toEqual(EMPTY_RECEIPT_OPTIONS);
    expect(EMPTY_RECEIPT_OPTIONS.showPaymentSummary).toBe(false);
    expect(paymentSummaryRows({ ...base, options: EMPTY_RECEIPT_OPTIONS })).toEqual([]);
  });

  it("una cotización no es un pago: no lleva resumen", () => {
    expect(paymentSummaryRows({ ...base, docType: "cotizacion" })).toEqual([]);
  });

  it("un recibo pagado se toma como pagado por completo", () => {
    const rows = paymentSummaryRows(base);
    const get = (l: string) => rows.find((r) => r.label === l)?.value;
    expect(get("Estado")).toBe("Pagada");
    expect(get("Fecha de pago")).toBe("2026-10-09");
    expect(get("Forma de pago")).toBe("Transferencia");
    expect(get("Importe pagado")).toBe("$1000.00");
    expect(get("Saldo pendiente")).toBeUndefined();
    expect(get("Referencia")).toBeUndefined();
  });

  it("un abono deja saldo pendiente y respeta fecha, referencia y quien atendió", () => {
    const rows = paymentSummaryRows({
      ...base,
      status: "pendiente",
      paymentInfo: { paidAt: "2026-10-01", reference: "TRX-77", amountPaidCents: 30_000, attendedBy: "Ana" },
    });
    const get = (l: string) => rows.find((r) => r.label === l)?.value;
    expect(get("Estado")).toBe("Pendiente de pago");
    expect(get("Fecha de pago")).toBeUndefined(); // sin pagar por completo no hay «fecha de pago»
    expect(get("Referencia")).toBe("TRX-77");
    expect(get("Importe pagado")).toBe("$300.00");
    expect(get("Saldo pendiente")).toBe("$700.00");
    expect(get("Atendió")).toBe("Ana");
  });

  it("el importe pagado nunca pasa del total y el responsable por defecto sale de la marca", () => {
    const rows = paymentSummaryRows({
      ...base,
      paymentInfo: { amountPaidCents: 999_999_999 },
      options: { ...base.options, signer: "Caja" },
    });
    expect(rows.find((r) => r.label === "Importe pagado")?.value).toBe("$1000.00");
    expect(rows.find((r) => r.label === "Atendió")?.value).toBe("Caja");
  });

  it("lee datos rotos sin tumbar nada", () => {
    expect(parsePaymentInfo("x")).toBeNull();
    expect(parsePaymentInfo({ paidAt: "ayer" })).toBeNull();
    expect(parsePaymentInfo({})).toBeNull();
    expect(parsePaymentInfo({ reference: "A1" })).toEqual({ reference: "A1" });
    expect(parseReceiptOptions({ showPaymentSummary: "si" })).toEqual(EMPTY_RECEIPT_OPTIONS);
  });
});
