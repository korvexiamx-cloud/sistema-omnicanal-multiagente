import { describe, expect, it } from "vitest";
import { itemsTotal } from "@/lib/lead-items";

const it_ = (amountCents: number | null, status: "interesado" | "agendado" | "comprado" | "cancelado" = "agendado", currency: string | null = null) => ({
  status,
  amountCents,
  currency,
});

describe("total del historial de servicios", () => {
  it("suma lo que tiene monto y no está cancelado", () => {
    const total = itemsTotal([it_(20000), it_(15000, "comprado"), it_(99900, "cancelado")], "MXN");
    expect(total).toEqual({ cents: 35000, currency: "MXN", count: 2 });
  });

  it("sin ningún monto no hay total", () => {
    expect(itemsTotal([], "MXN")).toBeNull();
    expect(itemsTotal([it_(null), it_(null, "comprado")], "MXN")).toBeNull();
    expect(itemsTotal([it_(5000, "cancelado")], "MXN")).toBeNull();
  });

  it("un monto sin moneda toma la del negocio", () => {
    expect(itemsTotal([it_(1000, "agendado", null), it_(500, "agendado", "MXN")], "MXN")).toEqual({
      cents: 1500,
      currency: "MXN",
      count: 2,
    });
  });

  it("con monedas distintas no se suma (no se inventa un tipo de cambio)", () => {
    expect(itemsTotal([it_(1000, "agendado", "MXN"), it_(1000, "agendado", "USD")], "MXN")).toBeNull();
  });
});
