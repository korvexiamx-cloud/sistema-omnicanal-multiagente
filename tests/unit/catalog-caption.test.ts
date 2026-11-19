import { describe, expect, it } from "vitest";
import { renderCatalogCaption } from "@/server/catalog/caption";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(overrides: Partial<CatalogItem>): CatalogItem {
  return {
    id: "cat_1",
    organizationId: "org_1",
    kind: "producto",
    name: "Producto Beta 200 EX",
    description: null,
    category: null,
    priceCents: 38500000,
    offerPriceCents: null,
    taxRateBp: null,
    currency: "MXN",
    imageMime: "image/jpeg",
    videoMime: null,
    linkUrl: null,
    stock: null,
    attributes: { marca: "Marca B", modelo: "Modelo 200", garantia: "1 año", medida: "30 x 20 cm" },
    available: true,
    bookable: false,
    videoCall: false,
    invoiceable: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("renderCatalogCaption", () => {
  it("arma la ficha con emojis a partir de los datos reales del artículo", () => {
    const caption = renderCatalogCaption(
      item({ description: "Producto en excelentes condiciones." })
    );
    expect(caption).toContain("📦 Producto: Producto Beta 200 EX");
    expect(caption).toContain("💰 Precio: $385,000.00");
    expect(caption).toContain("🏷️ Marca: Marca B");
    expect(caption).toContain("🔖 Modelo: Modelo 200");
    expect(caption).toContain("🛡️ Garantía: 1 año");
    expect(caption).toContain("📐 Medidas (largo × ancho × alto): 30 × 20 cm");
    expect(caption).toContain("✅ Disponible");
    expect(caption).toContain("Producto en excelentes condiciones.");
  });

  it("no inventa datos que no están capturados", () => {
    const caption = renderCatalogCaption(item({ attributes: null, description: null }));
    expect(caption).not.toContain("Marca");
    expect(caption).not.toContain("Medidas");
  });

  it("marca no disponible cuando el artículo está pausado", () => {
    const caption = renderCatalogCaption(item({ available: false }));
    expect(caption).toContain("🚫 No disponible");
  });

  it("precio a consultar cuando no hay priceCents", () => {
    const caption = renderCatalogCaption(item({ priceCents: null }));
    expect(caption).toContain("💰 Precio: a consultar");
  });

  it("con oferta, muestra el original tachado, el nuevo y el descuento", () => {
    const caption = renderCatalogCaption(item({ priceCents: 150000, offerPriceCents: 100000 }));
    expect(caption).toContain("🔥 ¡Oferta!");
    expect(caption).toContain("̶"); // original tachado
    expect(caption).toContain("➜ $1,000.00");
    expect(caption).toContain("(33% menos)");
    expect(caption).not.toContain("💰 Precio:");
  });

  it("con IVA en el artículo, la ficha muestra la tasa y el total", () => {
    const caption = renderCatalogCaption(item({ priceCents: 150000, taxRateBp: 1600 }));
    expect(caption).toContain("💰 Precio: $1,500.00 + IVA 16% (total $1,740.00)");
  });

  it("cada artículo usa su propia tasa (8 %)", () => {
    const caption = renderCatalogCaption(item({ priceCents: 150000, taxRateBp: 800 }));
    expect(caption).toContain("+ IVA 8% (total $1,620.00)");
  });

  it("con oferta e IVA, el total sale del precio de oferta", () => {
    const caption = renderCatalogCaption(
      item({ priceCents: 150000, offerPriceCents: 100000, taxRateBp: 1600 })
    );
    expect(caption).toContain("➜ $1,000.00 + IVA 16% (total $1,160.00)");
  });

  it("sin IVA o sin definir, la ficha queda como siempre", () => {
    for (const taxRateBp of [null, 0]) {
      const caption = renderCatalogCaption(item({ priceCents: 150000, taxRateBp }));
      expect(caption).toContain("💰 Precio: $1,500.00");
      expect(caption).not.toContain("IVA");
    }
  });

  it("una oferta no válida (mayor al precio) se ignora y no tacha nada", () => {
    const caption = renderCatalogCaption(item({ priceCents: 150000, offerPriceCents: 200000 }));
    expect(caption).toContain("💰 Precio: $1,500.00");
    expect(caption).not.toContain("̶");
  });
});
