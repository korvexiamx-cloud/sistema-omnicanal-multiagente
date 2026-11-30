import { describe, expect, it } from "vitest";
import { buildProposalPdf, wrapText } from "@/server/proposal/proposal-pdf";
import { DEFAULT_PROPOSAL, proposalTemplateSchema } from "@/lib/proposal";
import { toCsv } from "@/lib/csv";

const base = { issuerName: "Sistema Omnicanal", clientName: "Alex", issuedAt: new Date("2026-10-02T12:00:00Z") };

describe("buildProposalPdf", () => {
  it("genera un PDF válido con precio, IVA y secciones", () => {
    const pdf = buildProposalPdf({
      ...base,
      template: { ...DEFAULT_PROPOSAL, includes: ["Agente de IA", "CRM omnicanal"], amountCents: 300000, vat: "mas_iva", conditions: "Pago por adelantado." },
    });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("$3,000.00 MXN");
    expect(text).toContain("+ IVA");
    expect(text).toContain("Pago por adelantado.");
    expect(text).toContain("PRIVACIDAD Y SEGURIDAD");
    expect(text).toContain("EXPORTACI");
  });
  it("sin monto dice precio a convenir y no inventa cifras", () => {
    const text = buildProposalPdf({ ...base, template: DEFAULT_PROPOSAL }).toString("latin1");
    expect(text).toContain("Precio a convenir");
    expect(text).not.toContain("$0");
  });
  it("omite secciones desactivadas y condiciones vacías", () => {
    const text = buildProposalPdf({
      ...base,
      template: { ...DEFAULT_PROPOSAL, includeExport: false, includePrivacy: false },
    }).toString("latin1");
    expect(text).not.toContain("PRIVACIDAD Y SEGURIDAD");
    expect(text).not.toContain("CONDICIONES");
  });
  it("pagina textos largos", () => {
    const long = Array.from({ length: 80 }, (_, i) => `Punto número ${i + 1} con texto suficiente`);
    const text = buildProposalPdf({ ...base, template: { ...DEFAULT_PROPOSAL, includes: long } }).toString("latin1");
    expect(text).toMatch(/Página 2 de/);
  });
});

describe("wrapText", () => {
  it("no excede el ancho y respeta saltos", () => {
    const lines = wrapText("uno dos tres cuatro cinco seis siete ocho\nnueve", 10, 80);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines[lines.length - 1]).toBe("nueve");
  });
});

describe("proposalTemplateSchema", () => {
  it("rechaza montos negativos", () => {
    expect(proposalTemplateSchema.safeParse({ ...DEFAULT_PROPOSAL, amountCents: -1 }).success).toBe(false);
  });
});

describe("toCsv", () => {
  it("escapa comillas, comas y fórmulas", () => {
    const csv = toCsv(["a", "b"], [['di "hola", ok', "=HYPERLINK(1)"]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"di ""hola"", ok"');
    expect(csv).toContain("'=HYPERLINK(1)");
  });
});
