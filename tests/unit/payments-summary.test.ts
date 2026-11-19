import { describe, expect, it } from "vitest";
import { MANUAL_PAYMENT_METHODS, MANUAL_PAYMENT_METHOD_LABEL, summarizePayments } from "@/lib/payments-summary";

const link = (status: "created" | "paid" | "cancelled", amountCents: number, currency = "MXN") => ({ status, amountCents, currency });
const manual = (amountCents: number, currency = "MXN") => ({ amountCents, currency });

describe("resumen de Pagos (links de Stripe + pagos manuales)", () => {
  it("sin nada: ceros y MXN", () => {
    expect(summarizePayments([], [])).toEqual({ total: 0, pagados: 0, pendientes: 0, cobradoCents: 0, currency: "MXN", otherCurrency: 0 });
  });

  it("un pago manual cuenta como pagado y suma en «Cobrado» junto con los links pagados", () => {
    const s = summarizePayments([link("paid", 20000), link("created", 99900), link("cancelled", 5000)], [manual(65000), manual(15000)]);
    expect(s.total).toBe(5);
    expect(s.pagados).toBe(3);
    expect(s.pendientes).toBe(1);
    // 200 + 650 + 150 = 1000.00; el pendiente y el cancelado no suman.
    expect(s.cobradoCents).toBe(100000);
  });

  it("solo manuales también funciona (negocio sin Stripe)", () => {
    const s = summarizePayments([], [manual(65000)]);
    expect(s).toMatchObject({ total: 1, pagados: 1, pendientes: 0, cobradoCents: 65000, currency: "MXN" });
  });

  it("no suma monedas distintas: lo de otra moneda se cuenta aparte", () => {
    const s = summarizePayments([link("paid", 10000, "USD")], [manual(65000, "MXN"), manual(50000, "MXN")]);
    // La moneda del total es la del primer pago (USD); los dos en MXN no suman y se avisan.
    expect(s.currency).toBe("USD");
    expect(s.cobradoCents).toBe(10000);
    expect(s.otherCurrency).toBe(2);
  });
});

describe("métodos de pago manual", () => {
  it("cada método tiene su etiqueta", () => {
    for (const m of MANUAL_PAYMENT_METHODS) expect(MANUAL_PAYMENT_METHOD_LABEL[m]).toBeTruthy();
    expect([...MANUAL_PAYMENT_METHODS]).toEqual(["efectivo", "transferencia", "tarjeta", "otro"]);
  });
});
