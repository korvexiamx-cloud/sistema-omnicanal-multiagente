import { describe, expect, it } from "vitest";
import { asksForPrice } from "@/lib/price-intent";
import { collectMediaFiles, priceCardText } from "@/server/ai/pipeline";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(overrides: Partial<CatalogItem>): CatalogItem {
  return {
    id: "cat_1",
    organizationId: "org_1",
    kind: "servicio",
    name: "Agente de IA + CRM Multicanal",
    description: null,
    category: null,
    priceCents: 150000,
    offerPriceCents: null,
    taxRateBp: null,
    currency: "MXN",
    imageMime: "image/jpeg",
    videoMime: null,
    linkUrl: null,
    stock: null,
    attributes: {},
    available: true,
    bookable: false,
    videoCall: false,
    invoiceable: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("asksForPrice", () => {
  it.each([
    "¿Cuánto cuesta?",
    "cual es el precio",
    "me pasas precios",
    "Cuanto es la mensualidad",
    "¿Cuánto me sale el agente?",
    "a cómo sale",
    "me cotizas por favor",
    "how much is it",
  ])("detecta «%s»", (t) => expect(asksForPrice(t)).toBe(true));

  it.each(["hola buenas tardes", "¿cuánto tiempo tarda?", "quiero agendar una cita", "gracias", "", null])(
    "no detecta «%s»",
    (t) => expect(asksForPrice(t)).toBe(false)
  );
});

describe("el precio siempre manda la ficha completa", () => {
  const catalog = [item({})];

  it("sin la regla, un artículo ya mandado no se repite", () => {
    const files = collectMediaFiles("Son $1,500 más IVA.", [], [], catalog, new Set(["cat_1"]));
    expect(files).toEqual([]);
  });

  it("con la regla, sale de nuevo con la ficha de pie aunque ya se haya mandado", () => {
    const files = collectMediaFiles("Son $1,500 más IVA.", [], [], catalog, new Set(["cat_1"]), undefined, {
      customerText: "¿cuánto cuesta?",
    });
    expect(files).toHaveLength(1);
    expect(files[0]!.caption).toContain("Agente de IA + CRM Multicanal");
    expect(files[0]!.caption).toContain("1,500");
  });

  it("aunque el modelo no nombre el artículo ni cite su precio, con uno solo en el catálogo sale su ficha", () => {
    const files = collectMediaFiles("Tiene un costo muy accesible, ¿te cuento más?", [], [], catalog, new Set(), undefined, {
      customerText: "cuanto cuesta",
    });
    expect(files).toHaveLength(1);
  });

  it("con varios artículos, sale el que el cliente nombró", () => {
    const two = [item({}), item({ id: "cat_2", name: "Plan Básico", imageMime: "image/png" })];
    const files = collectMediaFiles("Claro, con gusto.", [], [], two, new Set(), undefined, {
      customerText: "precio del plan básico",
    });
    expect(files).toHaveLength(1);
    expect(files[0]!.assetId).toBe("catalog-cat_2");
  });

  it("si el cliente nombra OTRO artículo (sin foto), no sale la ficha del único con foto (precio equivocado)", () => {
    const two = [item({}), item({ id: "cat_2", name: "Plan Básico", imageMime: null, priceCents: 90000 })];
    const files = collectMediaFiles("Claro, con gusto.", [], [], two, new Set(), undefined, {
      customerText: "cuanto cuesta el plan básico",
    });
    expect(files).toHaveLength(0);
    expect(priceCardText("Claro, con gusto.", "cuanto cuesta el plan básico", two)).toContain("Plan Básico");
  });

  it("un artículo sin foto ni video lleva su ficha como texto", () => {
    const noMedia = [item({ imageMime: null })];
    const card = priceCardText("Son $1,500.", "cuanto cuesta", noMedia);
    expect(card).toContain("Agente de IA + CRM Multicanal");
    expect(card).toContain("Precio");
  });

  it("no repite la ficha si el texto ya la trae", () => {
    const noMedia = [item({ imageMime: null })];
    const first = priceCardText("x", "precio", noMedia);
    expect(priceCardText(`Mira:\n${first}`, "precio", noMedia)).toBe("");
  });

  it("un artículo con foto no se duplica como texto", () => {
    expect(priceCardText("Son $1,500.", "cuanto cuesta", catalog)).toBe("");
  });
});
