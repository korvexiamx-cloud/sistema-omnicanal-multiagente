import { describe, expect, it } from "vitest";
import { SETUP_FEE_KEY, catalogSetupFeeCents } from "@/lib/catalog-kinds";
import { renderCatalog } from "@/server/ai/prompts";
import { renderCatalogCaption } from "@/server/catalog/caption";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(overrides: Partial<CatalogItem>): CatalogItem {
  return {
    id: "cat_1",
    organizationId: "org_1",
    kind: "servicio",
    name: "Plan mensual",
    description: null,
    category: null,
    priceCents: 59900,
    offerPriceCents: null,
    taxRateBp: 1600,
    currency: "MXN",
    imageMime: null,
    videoMime: null,
    linkUrl: null,
    stock: null,
    attributes: null,
    available: true,
    bookable: false,
    invoiceable: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as CatalogItem;
}

describe("cargo inicial opcional del catálogo", () => {
  it("sin cargo inicial nada cambia", () => {
    expect(catalogSetupFeeCents(null)).toBeNull();
    expect(catalogSetupFeeCents({ [SETUP_FEE_KEY]: 0 })).toBeNull();
    expect(catalogSetupFeeCents({ [SETUP_FEE_KEY]: "x" })).toBeNull();
    const text = renderCatalog([item({})]);
    expect(text).not.toContain("CARGO INICIAL");
    expect(renderCatalogCaption(item({}))).not.toContain("Cargo inicial");
  });

  it("lee el cargo en centavos y lo muestra al agente y en la ficha, con IVA", () => {
    const attrs = { [SETUP_FEE_KEY]: 100000 };
    expect(catalogSetupFeeCents(attrs)).toBe(100000);
    const text = renderCatalog([item({ attributes: attrs })]);
    expect(text).toContain("CARGO INICIAL");
    expect(text).toContain("1,000.00");
    expect(text).toContain("1,160.00");
    const caption = renderCatalogCaption(item({ attributes: attrs }));
    expect(caption).toContain("Cargo inicial (pago único)");
    expect(caption).not.toContain(SETUP_FEE_KEY);
  });
});

describe("primer cobro combinado (cargo inicial + 1.ª mensualidad)", () => {
  it("calcula subtotal y total con IVA, usando la oferta si la hay", async () => {
    const { firstPaymentCents } = await import("@/lib/catalog-setup");
    const attrs = { [SETUP_FEE_KEY]: 100000 };
    expect(firstPaymentCents(item({ attributes: attrs }))).toEqual({ subtotalCents: 159900, totalCents: 185484 });
    expect(firstPaymentCents(item({ attributes: attrs, offerPriceCents: 49900 }))).toEqual({
      subtotalCents: 149900,
      totalCents: 173884,
    });
    expect(firstPaymentCents(item({}))).toBeNull();
  });

  it("el agente lo ve en el catálogo y la ficha lo muestra", () => {
    const attrs = { [SETUP_FEE_KEY]: 100000 };
    expect(renderCatalog([item({ attributes: attrs })])).toContain("PRIMER COBRO");
    expect(renderCatalog([item({ attributes: attrs })])).toContain("185484 centavos");
    expect(renderCatalogCaption(item({ attributes: attrs }))).toContain("Primer pago");
  });

  it("el guardia de precios acepta el cargo inicial y el primer cobro combinado", async () => {
    const { allowedAmountsCents } = await import("@/server/ai/price-guard");
    const allowed = allowedAmountsCents({ items: [{ priceCents: 59900, taxRateBp: 1600, setupCents: 100000 }] });
    for (const v of [100000, 116000, 159900, 185484, 69484]) expect(allowed.has(v)).toBe(true);
    expect(allowed.has(123456)).toBe(false);
  });
});
