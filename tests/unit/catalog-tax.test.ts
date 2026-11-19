import { describe, expect, it } from "vitest";
import {
  itemRateBp,
  ivaCents,
  sharedQuoteRateBp,
  snapToTaxTotal,
  taxActive,
  taxPctLabel,
  totalWithTaxCents,
} from "@/lib/catalog-tax";

const iva16 = { taxRateBp: 1600 };
const iva8 = { taxRateBp: 800 };

describe("IVA por artículo", () => {
  it("sin definir, o en 0, no suma nada", () => {
    expect(taxActive({})).toBe(false);
    expect(taxActive({ taxRateBp: null })).toBe(false);
    expect(taxActive({ taxRateBp: 0 })).toBe(false);
    expect(itemRateBp({ taxRateBp: null })).toBe(0);
    expect(totalWithTaxCents(150000, { taxRateBp: null })).toBe(150000);
    expect(totalWithTaxCents(150000, { taxRateBp: 0 })).toBe(150000);
  });

  it("16 % y 8 % sobre el mismo precio dan totales distintos", () => {
    expect(totalWithTaxCents(150000, iva16)).toBe(174000); // $1,500 + 16 % = $1,740
    expect(totalWithTaxCents(150000, iva8)).toBe(162000); // $1,500 + 8 % = $1,620
  });

  it("redondea al centavo como el Facturador", () => {
    // 99.99 * 16 % = 15.9984 -> 16.00
    expect(ivaCents(9999, 1600)).toBe(1600);
    expect(totalWithTaxCents(9999, iva16)).toBe(11599);
  });

  it("etiqueta la tasa", () => {
    expect(taxPctLabel(1600)).toBe("16%");
    expect(taxPctLabel(800)).toBe("8%");
    expect(taxPctLabel(850)).toBe("8.5%");
  });
});

describe("snapToTaxTotal (red de seguridad del cobro)", () => {
  it("si manda el precio sin IVA de un artículo con IVA, cobra el total", () => {
    const items = [{ priceCents: 150000, ...iva16 }];
    expect(snapToTaxTotal(150000, items)).toEqual({ amountCents: 174000, snapped: true });
  });

  it("usa la tasa de ESE artículo (8 % vs 16 %)", () => {
    const items = [
      { priceCents: 150000, ...iva16 },
      { priceCents: 80000, ...iva8 },
    ];
    expect(snapToTaxTotal(150000, items).amountCents).toBe(174000);
    expect(snapToTaxTotal(80000, items).amountCents).toBe(86400);
  });

  it("si ya mandó el total con IVA, lo respeta", () => {
    expect(snapToTaxTotal(174000, [{ priceCents: 150000, ...iva16 }])).toEqual({
      amountCents: 174000,
      snapped: false,
    });
  });

  it("un artículo sin IVA se cobra tal cual", () => {
    expect(snapToTaxTotal(150000, [{ priceCents: 150000, taxRateBp: 0 }]).snapped).toBe(false);
    expect(snapToTaxTotal(150000, [{ priceCents: 150000, taxRateBp: null }]).snapped).toBe(false);
  });

  it("no toca un monto que no es de ningún artículo", () => {
    expect(snapToTaxTotal(50000, [{ priceCents: 150000, ...iva16 }]).snapped).toBe(false);
  });

  it("usa el precio de oferta como base si hay oferta vigente", () => {
    const items = [{ priceCents: 150000, offerPriceCents: 100000, ...iva16 }];
    expect(snapToTaxTotal(100000, items)).toEqual({ amountCents: 116000, snapped: true });
  });

  it("ignora artículos no disponibles", () => {
    expect(snapToTaxTotal(150000, [{ priceCents: 150000, available: false, ...iva16 }]).snapped).toBe(false);
  });

  it("no adivina cuando hay ambigüedad", () => {
    // mismo precio base, uno con IVA y otro sin
    expect(
      snapToTaxTotal(150000, [
        { priceCents: 150000, ...iva16 },
        { priceCents: 150000, taxRateBp: 0 },
      ]).snapped
    ).toBe(false);
    // mismo precio base con tasas distintas
    expect(
      snapToTaxTotal(150000, [
        { priceCents: 150000, ...iva16 },
        { priceCents: 150000, ...iva8 },
      ]).snapped
    ).toBe(false);
    // el monto es el precio base de uno y el TOTAL de otro (129310 * 1.16 = 150000)
    expect(
      snapToTaxTotal(150000, [
        { priceCents: 150000, ...iva16 },
        { priceCents: 129310, ...iva16 },
      ]).snapped
    ).toBe(false);
  });
});

describe("sharedQuoteRateBp (IVA de una cotización)", () => {
  it("todos con la misma tasa: esa tasa (aunque sea 0)", () => {
    expect(sharedQuoteRateBp([iva16, iva16], 1600)).toBe(1600);
    expect(sharedQuoteRateBp([iva8], 1600)).toBe(800);
    expect(sharedQuoteRateBp([{ taxRateBp: 0 }], 1600)).toBe(0);
  });

  it("alguno sin definir: usa la del Facturador, como antes", () => {
    expect(sharedQuoteRateBp([iva8, { taxRateBp: null }], 1600)).toBe(1600);
    expect(sharedQuoteRateBp([{}], 1600)).toBe(1600);
  });

  it("tasas distintas en la misma cotización: usa la del Facturador", () => {
    expect(sharedQuoteRateBp([iva8, iva16], 1600)).toBe(1600);
  });

  it("sin artículos, usa la del Facturador", () => {
    expect(sharedQuoteRateBp([], 1600)).toBe(1600);
  });
});
