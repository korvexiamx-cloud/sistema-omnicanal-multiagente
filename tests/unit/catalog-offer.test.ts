import { describe, expect, it } from "vitest";
import {
  activeOfferCents,
  effectivePriceCents,
  offerError,
  offerPercentOff,
  strikeText,
} from "@/lib/catalog-offer";

describe("ofertas del catálogo", () => {
  it("sin oferta, el precio efectivo es el normal", () => {
    expect(effectivePriceCents({ priceCents: 150000 })).toBe(150000);
    expect(effectivePriceCents({ priceCents: 150000, offerPriceCents: null })).toBe(150000);
    expect(activeOfferCents({ priceCents: 150000, offerPriceCents: null })).toBeNull();
  });

  it("con oferta menor, el efectivo es la oferta", () => {
    const item = { priceCents: 150000, offerPriceCents: 100000 };
    expect(activeOfferCents(item)).toBe(100000);
    expect(effectivePriceCents(item)).toBe(100000);
    expect(offerPercentOff(item)).toBe(33);
  });

  it("una oferta igual o mayor al precio se ignora (nunca encarece)", () => {
    expect(effectivePriceCents({ priceCents: 1000, offerPriceCents: 1000 })).toBe(1000);
    expect(effectivePriceCents({ priceCents: 1000, offerPriceCents: 2000 })).toBe(1000);
    expect(offerPercentOff({ priceCents: 1000, offerPriceCents: 2000 })).toBeNull();
  });

  it("sin precio original no hay oferta (precio a consultar)", () => {
    expect(effectivePriceCents({ priceCents: null, offerPriceCents: 500 })).toBeNull();
  });

  it("una oferta de $0 es válida (gratis)", () => {
    expect(effectivePriceCents({ priceCents: 1000, offerPriceCents: 0 })).toBe(0);
  });

  it("valida la oferta frente al precio", () => {
    expect(offerError(1000, null)).toBeNull();
    expect(offerError(1000, 500)).toBeNull();
    expect(offerError(1000, 1000)).toMatch(/menor/);
    expect(offerError(null, 500)).toMatch(/precio original/);
  });

  it("tacha con Unicode y respeta los espacios", () => {
    expect(strikeText("$1,500")).toBe("$̶" + "1̶" + ",̶" + "5̶" + "0̶" + "0̶");
    expect(strikeText("a b")).toBe("a̶ b̶");
  });
});
