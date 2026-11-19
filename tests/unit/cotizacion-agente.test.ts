import { describe, expect, it } from "vitest";
import { agentActionSchema, degradeAction } from "@/server/ai/actions";
import { renderQuoteText, resolveQuoteLines } from "@/server/invoices/quote";

const item = (o: Record<string, unknown>) =>
  ({
    id: "c1",
    name: "Agente de IA",
    priceCents: 300000,
    currency: "MXN",
    available: true,
    stock: null,
    ...o,
  }) as never;

describe("send_quote", () => {
  it("solo existe con cotizaciones encendidas", () => {
    const call = { action: "send_quote", items: [{ name: "Agente de IA" }] };
    expect(agentActionSchema({ agenda: false, pagos: false }).safeParse(call).success).toBe(false);
    expect(agentActionSchema({ agenda: false, pagos: false, cotizaciones: true }).safeParse(call).success).toBe(true);
  });

  it("se degrada a su reply", () => {
    const call = { action: "send_quote", items: [{ name: "x" }], reply: "Va" } as never;
    expect(degradeAction(call)).toEqual({ action: "reply", text: "Va" });
  });
});

describe("resolveQuoteLines", () => {
  const catalog = [
    item({}),
    item({ id: "c2", name: "Instalación", priceCents: 50000 }),
    item({ id: "c3", name: "Agotado", stock: 0 }),
    item({ id: "c4", name: "Sin precio", priceCents: null }),
    item({ id: "c5", name: "Dólares", currency: "USD" }),
  ];

  it("toma el precio del catálogo e ignora nombres inventados", () => {
    const r = resolveQuoteLines(catalog, [{ name: "agente de ia", quantity: 2 }, { name: "Inventado" }]);
    expect(r).toEqual({
      currency: "MXN",
      items: [{ description: "Agente de IA", quantity: 2, unitCents: 300000, catalogItemId: "c1" }],
    });
  });

  it("descarta agotados, sin precio y otra moneda", () => {
    const r = resolveQuoteLines(catalog, [{ name: "Agotado" }, { name: "Sin precio" }, { name: "Instalación" }, { name: "Dólares" }]);
    expect(r?.items.map((i) => i.description)).toEqual(["Instalación"]);
  });

  it("null si nada resuelve", () => {
    expect(resolveQuoteLines(catalog, [{ name: "Nada" }])).toBeNull();
  });
});

describe("renderQuoteText", () => {
  it("suma IVA y trae el folio", () => {
    const t = renderQuoteText({
      number: "COT-0001",
      businessName: "el operador",
      items: [{ description: "Agente de IA", quantity: 1, unitCents: 300000 }],
      currency: "MXN",
      taxRateBp: 1600,
      dueDate: null,
      paymentInstructions: "",
    });
    expect(t).toContain("COT-0001");
    expect(t).toContain("3,480.00");
  });
});
