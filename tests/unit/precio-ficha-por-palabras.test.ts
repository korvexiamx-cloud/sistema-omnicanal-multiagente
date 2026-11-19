import { describe, expect, it } from "vitest";
import { matchCatalogByName } from "@/lib/catalog-match";
import { priceCardText } from "@/server/ai/pipeline";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(id: string, name: string, priceCents: number, overrides: Partial<CatalogItem> = {}): CatalogItem {
  return {
    id,
    organizationId: "org_1",
    kind: "servicio",
    name,
    description: null,
    category: null,
    priceCents,
    offerPriceCents: null,
    taxRateBp: null,
    currency: "MXN",
    imageMime: null,
    videoMime: null,
    linkUrl: null,
    stock: null,
    attributes: {},
    available: true,
    bookable: true,
    videoCall: false,
    invoiceable: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const dental = [
  item("c1", "Valoración dental", 30000),
  item("c2", "Limpieza dental", 65000),
  item("c3", "Ortodoncia (brackets)", 1800000, { category: "Ortodoncia" }),
  item("c4", "Consulta de ortodoncia", 80000, { category: "Ortodoncia" }),
  item("c5", "Brackets metálicos convencionales", 2400000, { category: "Ortodoncia" }),
  item("c6", "Implante dental (USD)", 100000, { currency: "USD" }),
];

describe("matchCatalogByName", () => {
  it("«ortodoncia» a secas trae el artículo que lleva ese nombre, no toda la familia", () => {
    expect(matchCatalogByName(dental, "Hola, cuánto cuesta la ortodoncia?")?.id).toBe("c3");
  });

  it("tolera una letra de error («brakets»)", () => {
    expect(matchCatalogByName(dental, "kiero brakets cuanto sale k tan lxs hrs")?.id).toBe("c3");
  });

  it("empata por el más específico: más palabras del nombre ganan", () => {
    expect(matchCatalogByName(dental, "cuanto cuestan los brackets metalicos")?.id).toBe("c5");
  });

  it("sin palabras con contenido no elige nada", () => {
    expect(matchCatalogByName(dental, "cuanto cuesta")).toBeUndefined();
    expect(matchCatalogByName(dental, "hola buenas tardes")).toBeUndefined();
  });

  it("ignora los artículos apagados", () => {
    const off = dental.map((i) => (i.id === "c3" ? { ...i, available: false } : i));
    expect(matchCatalogByName(off, "precio de la ortodoncia")?.id).toBe("c4");
  });
});

describe("priceCardText: el cliente pide el precio sin decir el nombre completo", () => {
  it("manda la ficha de ortodoncia aunque el modelo hable de la valoración", () => {
    const card = priceCardText("¿Te muestro horarios para una Valoración dental?", "cuánto cuesta la ortodoncia?", dental);
    expect(card).toContain("Ortodoncia (brackets)");
    expect(card).not.toContain("Valoración dental");
  });

  it("«brakets» con error de dedo también", () => {
    expect(priceCardText("Claro.", "kiero brakets cuanto sale", dental)).toContain("Ortodoncia (brackets)");
  });

  it("sin palabras que coincidan, sigue como antes (lo que el texto nombra)", () => {
    expect(priceCardText("La Limpieza dental sale en $650.", "cuanto cuesta", dental)).toContain("Limpieza dental");
  });

  it("el nombre completo sigue funcionando", () => {
    expect(priceCardText("Claro.", "cuanto cuesta la limpieza dental", dental)).toContain("Limpieza dental");
  });
});
