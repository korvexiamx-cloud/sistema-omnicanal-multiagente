import { describe, expect, it } from "vitest";
import {
  allowedAmountsCents,
  extractAmountsCents,
  parseMoneyToCents,
  ungroundedAmountsCents,
} from "@/server/ai/price-guard";

describe("parseMoneyToCents", () => {
  it("entiende los formatos habituales", () => {
    expect(parseMoneyToCents("300")).toBe(30000);
    expect(parseMoneyToCents("2,800")).toBe(280000);
    expect(parseMoneyToCents("2,800.00")).toBe(280000);
    expect(parseMoneyToCents("2.800")).toBe(280000);
    expect(parseMoneyToCents("300.50")).toBe(30050);
    expect(parseMoneyToCents("1,234,567.89")).toBe(123456789);
    expect(parseMoneyToCents("2,800.")).toBe(280000);
  });

  it("rechaza lo que no es un monto", () => {
    expect(parseMoneyToCents("abc")).toBeNull();
    expect(parseMoneyToCents("")).toBeNull();
  });
});

describe("extractAmountsCents", () => {
  it("encuentra montos con $ y con «pesos / MXN»", () => {
    expect(extractAmountsCents("El servicio B cuesta $2,800.00 por tratamiento.")).toEqual([280000]);
    expect(extractAmountsCents("Son 300 pesos y 1,500 MXN")).toEqual([30000, 150000]);
    expect(extractAmountsCents("La valoración cuesta $300.")).toEqual([30000]);
  });

  it("ignora números que no son dinero", () => {
    expect(extractAmountsCents("Tu cita es el 8 de octubre a las 10:00, dura 2 h, llama al 686 123 4567")).toEqual([]);
  });
});

describe("ungroundedAmountsCents", () => {
  const items = [
    { priceCents: 280000 }, // servicio B
    { priceCents: 30000, offerPriceCents: 25000 }, // valoración con oferta
    { priceCents: 100000, taxRateBp: 1600 }, // con IVA 16 %
  ];
  const allowed = allowedAmountsCents({ items, extra: [500000] });

  it("acepta los precios configurados: precio, oferta, total con IVA y monto del trato", () => {
    for (const t of [
      "El servicio B cuesta $2,800.00",
      "La valoración $300 (hoy en oferta: $250)",
      "Son $1,160 con IVA incluido",
      "Tu trato va en $5,000",
    ]) {
      expect(ungroundedAmountsCents(t, allowed), t).toEqual([]);
    }
  });

  it("acepta totales simples que salen de esos precios", () => {
    expect(ungroundedAmountsCents("Dos valoraciones serían $600", allowed)).toEqual([]);
    expect(ungroundedAmountsCents("Servicio B más valoración: $3,100", allowed)).toEqual([]);
  });

  it("detecta un precio inventado", () => {
    expect(ungroundedAmountsCents("El servicio B cuesta $1,990", allowed)).toEqual([199000]);
    expect(ungroundedAmountsCents("La valoración son 450 pesos", allowed)).toEqual([45000]);
  });

  it("acepta un monto escrito tal cual en el conocimiento o las instrucciones", () => {
    const grounding = "Anticipo de $500 para reservar. La primera consulta ortodóntica cuesta $800.";
    expect(ungroundedAmountsCents("El anticipo es de $500", allowed, grounding)).toEqual([]);
    expect(ungroundedAmountsCents("La consulta de servicio D cuesta $800", allowed, grounding)).toEqual([]);
    expect(ungroundedAmountsCents("La consulta de servicio D cuesta $970", allowed, grounding)).toEqual([97000]);
  });

  it("repetir lo que dijo el cliente o hablar de pagos a meses no es inventar", () => {
    const cliente = "Mi presupuesto es de $4,300";
    expect(ungroundedAmountsCents("Con tu presupuesto de $4,300 te alcanza", allowed, cliente)).toEqual([]);
    expect(ungroundedAmountsCents("A 3 meses serían pagos de $933.33", allowed)).toEqual([]);
  });

  it("sin montos en el texto no hay nada que validar", () => {
    expect(ungroundedAmountsCents("Claro, ¿para cuándo te gustaría?", allowed)).toEqual([]);
  });
});
