import { describe, expect, it } from "vitest";
import {
  formatMoneyCents,
  isCurrency,
  parseMoneyToCents,
  sumable,
} from "@/lib/money";

describe("parseMoneyToCents", () => {
  it("acepta lo que la gente teclea de verdad", () => {
    expect(parseMoneyToCents("12500")).toBe(1_250_000);
    expect(parseMoneyToCents("12,500")).toBe(1_250_000);
    expect(parseMoneyToCents("12,500.50")).toBe(1_250_050);
    expect(parseMoneyToCents("$12 500.50")).toBe(1_250_050);
    expect(parseMoneyToCents("  900  ")).toBe(90_000);
  });

  it("un decimal solo no se confunde con millares", () => {
    // "12.5" son doce cincuenta, no doce mil quinientos.
    expect(parseMoneyToCents("12.5")).toBe(1_250);
    expect(parseMoneyToCents("12,5")).toBe(1_250);
  });

  it("trata el punto de millares como millares, no como decimales", () => {
    // "12.500" con tres dígitos detrás es doce mil quinientos.
    expect(parseMoneyToCents("12.500")).toBe(1_250_000);
  });

  it("sin número reconocible devuelve null, no cero", () => {
    // Un 0 se leería como "este trato no vale nada", que es un dato distinto
    // de "nadie capturó el monto".
    expect(parseMoneyToCents("")).toBeNull();
    expect(parseMoneyToCents("   ")).toBeNull();
    expect(parseMoneyToCents("$")).toBeNull();
    expect(parseMoneyToCents("no sé")).toBeNull();
  });

  it("el cero explícito sí es un cero", () => {
    expect(parseMoneyToCents("0")).toBe(0);
  });
});

describe("sumable", () => {
  it("solo suma lo que está en la moneda del negocio", () => {
    expect(sumable({ amountCents: 1000, currency: "MXN" }, "MXN")).toBe(true);
    expect(sumable({ amountCents: 1000, currency: "USD" }, "MXN")).toBe(false);
  });

  it("un monto sin moneda se asume en la del negocio", () => {
    // Es el caso de los leads capturados antes de que existiera la columna.
    expect(sumable({ amountCents: 1000, currency: null }, "MXN")).toBe(true);
  });

  it("sin monto no suma, aunque la moneda coincida", () => {
    expect(sumable({ amountCents: null, currency: "MXN" }, "MXN")).toBe(false);
  });

  it("cambiar la moneda del negocio cambia lo sumable", () => {
    const monto = { amountCents: 1000, currency: "USD" };
    expect(sumable(monto, "MXN")).toBe(false);
    expect(sumable(monto, "USD")).toBe(true);
  });
});

describe("formatMoneyCents", () => {
  it("formatea en la moneda pedida", () => {
    const out = formatMoneyCents(1_250_050, "MXN");
    expect(out).toContain("12,500.50");
  });

  it("null entra, null sale: no inventa un $0.00", () => {
    expect(formatMoneyCents(null, "MXN")).toBeNull();
    expect(formatMoneyCents(undefined, "MXN")).toBeNull();
  });

  it("una moneda que el runtime no conoce degrada sin romper la pantalla", () => {
    const out = formatMoneyCents(1_000, "XXX_INVALIDA");
    expect(out).toBe("10.00 XXX_INVALIDA");
  });
});

describe("catálogo de monedas", () => {
  it("valida entradas basura", () => {
    expect(isCurrency("MXN")).toBe(true);
    expect(isCurrency("mxn")).toBe(false);
    expect(isCurrency("pesos")).toBe(false);
    expect(isCurrency(null)).toBe(false);
  });
});

import { formatMoneyCompact } from "@/lib/money";
import { adjustTotals, summarizeOpen, type StageTotals } from "@/lib/pipeline-totals";

describe("formatMoneyCompact", () => {
  it("formato mexicano, sin decimales cuando son .00", () => {
    expect(formatMoneyCompact(750_000, "MXN")).toBe("$7,500 MXN");
    expect(formatMoneyCompact(150_000, "MXN")).toBe("$1,500 MXN");
    expect(formatMoneyCompact(0, "MXN")).toBe("$0 MXN");
  });
  it("con centavos los conserva", () => {
    expect(formatMoneyCompact(125_050, "MXN")).toBe("$1,250.50 MXN");
  });
});

describe("totales del pipeline", () => {
  const base: StageTotals[] = [
    { stageId: "a", kind: "open", count: 2, totalCents: 300_000, withoutAmount: 0, otherCurrency: 0 },
    { stageId: "b", kind: "open", count: 1, totalCents: 150_000, withoutAmount: 0, otherCurrency: 0 },
    { stageId: "c", kind: "won", count: 4, totalCents: 600_000, withoutAmount: 0, otherCurrency: 0 },
    { stageId: "d", kind: "lost", count: 1, totalCents: 0, withoutAmount: 1, otherCurrency: 0 },
  ];

  it("el abierto excluye ganadas y perdidas", () => {
    expect(summarizeOpen(base)).toEqual({ cents: 450_000, deals: 3 });
  });

  it("mover una tarjeta pasa su monto de una columna a otra", () => {
    const lead = { amountCents: 150_000, currency: "MXN" };
    const next = adjustTotals(base, { fromStageId: "a", toStageId: "b", before: lead, after: lead }, "MXN");
    expect(next.find((t) => t.stageId === "a")).toMatchObject({ count: 1, totalCents: 150_000 });
    expect(next.find((t) => t.stageId === "b")).toMatchObject({ count: 2, totalCents: 300_000 });
    expect(summarizeOpen(next)).toEqual({ cents: 450_000, deals: 3 });
  });

  it("mover a Cliente saca el monto del pipeline abierto", () => {
    const lead = { amountCents: 150_000, currency: "MXN" };
    const next = adjustTotals(base, { fromStageId: "b", toStageId: "c", before: lead, after: lead }, "MXN");
    expect(summarizeOpen(next)).toEqual({ cents: 300_000, deals: 2 });
  });

  it("editar el monto ajusta solo su columna; sin monto o en otra moneda no suma", () => {
    const next = adjustTotals(
      base,
      {
        fromStageId: "a",
        toStageId: "a",
        before: { amountCents: 150_000, currency: "MXN" },
        after: { amountCents: null, currency: null },
      },
      "MXN"
    );
    expect(next.find((t) => t.stageId === "a")).toMatchObject({ count: 2, totalCents: 150_000, withoutAmount: 1 });
    const usd = adjustTotals(
      base,
      { fromStageId: "a", toStageId: "a", before: { amountCents: 150_000, currency: "MXN" }, after: { amountCents: 9_900, currency: "USD" } },
      "MXN"
    );
    expect(usd.find((t) => t.stageId === "a")).toMatchObject({ totalCents: 150_000, otherCurrency: 1 });
  });
});
