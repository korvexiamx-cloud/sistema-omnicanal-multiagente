import { describe, expect, it } from "vitest";
import { renderCatalog } from "@/server/ai/prompts";
import { renderCatalogCaption } from "@/server/catalog/caption";
import { catalogPriceMode, priceModePrefix } from "@/lib/catalog-kinds";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(overrides: Partial<CatalogItem>): CatalogItem {
  return {
    id: "cat_1",
    organizationId: "org_1",
    kind: "servicio",
    name: "Servicio A",
    description: null,
    category: null,
    priceCents: 30000,
    offerPriceCents: null,
    taxRateBp: null,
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

describe("tipo de precio: fijo / desde / a partir de", () => {
  it("sin la clave o con un valor raro es fijo (lo ya guardado no cambia)", () => {
    expect(catalogPriceMode(null)).toBe("fijo");
    expect(catalogPriceMode({ precio_tipo: "otro" })).toBe("fijo");
    expect(catalogPriceMode({ precio_tipo: "desde" })).toBe("desde");
    expect(priceModePrefix("a_partir")).toBe("a partir de ");
  });

  it("la ficha dice «desde» / «a partir de» antes del monto", () => {
    const fijo = renderCatalogCaption(item({}));
    expect(fijo).toContain("Precio: $300.00");
    expect(renderCatalogCaption(item({ attributes: { precio_tipo: "desde" } }))).toContain("Precio: desde $300.00");
    expect(renderCatalogCaption(item({ attributes: { precio_tipo: "a_partir" } }))).toContain(
      "Precio: a partir de $300.00"
    );
    expect(renderCatalogCaption(item({ attributes: { precio_tipo: "desde" } }))).not.toContain("precio_tipo");
  });

  it("el agente ve que es un precio de referencia, y un precio fijo no lleva la nota", () => {
    const desde = renderCatalog([item({ attributes: { precio_tipo: "desde" } })]);
    expect(desde).toContain("desde $300.00");
    expect(desde).toContain("precio de referencia");
    expect(desde).not.toContain("precio_tipo");
    expect(renderCatalog([item({})])).not.toContain("precio de referencia");
  });
});
