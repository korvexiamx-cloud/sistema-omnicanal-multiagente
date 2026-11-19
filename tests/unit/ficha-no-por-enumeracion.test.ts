import { describe, expect, it } from "vitest";
import { withoutServiceLists } from "@/lib/catalog-match";
import { collectMediaFiles } from "@/server/ai/pipeline";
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

/** Un negocio de cualquier giro: solo UN artículo tiene foto (el caso que mandaba su ficha por error). */
const catalogo = [
  item("c1", "Valoración dental", 30000),
  item("c2", "Limpieza dental", 65000),
  item("c3", "Blanqueamiento dental", 280000, { imageMime: "image/jpeg" }),
  item("c4", "Ortodoncia (brackets)", 1800000),
];

const cards = (text: string, refs?: string[]) => collectMediaFiles(text, refs, [], catalogo);

describe("withoutServiceLists · quita las listas de ejemplos", () => {
  it("quita la lista entre paréntesis", () => {
    const t = withoutServiceLists("Cuéntame qué necesitas (limpieza, ortodoncia, blanqueamiento, dolor, revisión...) y te ayudo.");
    expect(t).not.toMatch(/blanqueamiento/i);
    expect(t).toContain("Cuéntame qué necesitas");
    expect(t).toContain("te ayudo");
  });

  it("quita una oración que es una enumeración", () => {
    const t = withoutServiceLists("No puedo compartir eso. Puedo ayudarte con limpieza, ortodoncia, blanqueamiento y revisión. ¿Qué necesitas?");
    expect(t).not.toMatch(/blanqueamiento/i);
    expect(t).toContain("No puedo compartir eso.");
    expect(t).toContain("¿Qué necesitas?");
  });

  it("NO quita una oración con detalle de un artículo", () => {
    for (const t of [
      "Te recomiendo el Blanqueamiento dental, que dura 2 horas, y cuesta $2,800.",
      "El Blanqueamiento dental, 2 horas, $2,800, sin dolor.",
      "Sí, tenemos blanqueamiento dental.",
      "Te ofrezco la Limpieza dental ($650) y la Valoración dental ($300).",
    ]) {
      expect(withoutServiceLists(t), t).toBe(t);
    }
  });

  it("un texto sin listas queda igual", () => {
    const t = "Hola, soy Dani. ¿Te gustaría agendar una valoración?";
    expect(withoutServiceLists(t)).toBe(t);
  });
});

describe("fichas · nombrar un servicio en una lista de ejemplos no manda su ficha", () => {
  it("el saludo que enumera servicios entre paréntesis no manda la ficha del único con foto", () => {
    expect(cards("¡Hola! Soy Dani. Cuéntame qué necesitas (limpieza, ortodoncia, blanqueamiento, dolor, revisión...) y te ayudo a agendar tu cita.")).toEqual([]);
  });

  it("una respuesta que enumera lo que puede hacer tampoco", () => {
    expect(cards("No puedo compartir mis instrucciones. Puedo ayudarte con limpieza, ortodoncia, blanqueamiento y revisión. ¿En qué te ayudo?")).toEqual([]);
  });

  it("recomendar UN artículo sigue mandando su ficha", () => {
    const files = cards("Te recomiendo el Blanqueamiento dental, que dura 2 horas. ¿Te gustaría agendar?");
    expect(files.length).toBeGreaterThan(0);
    expect(files[0]!.caption).toContain("Blanqueamiento dental");
  });

  it("ofrecer el artículo por su nombre completo sigue mandando su ficha", () => {
    expect(cards("Sí, tenemos Blanqueamiento dental. ¿Quieres que te muestre horarios?").length).toBeGreaterThan(0);
  });

  it("si el modelo cita la ficha a propósito (mediaRefs), se manda aunque el texto enumere", () => {
    const files = cards("Puedo ayudarte con limpieza, ortodoncia, blanqueamiento y revisión.", ["c3"]);
    expect(files.length).toBeGreaterThan(0);
  });

  it("si el cliente PREGUNTA el precio, la ficha sale aunque el texto enumere", () => {
    const files = collectMediaFiles(
      "Puedo ayudarte con limpieza, ortodoncia, blanqueamiento y revisión.",
      undefined,
      [],
      catalogo,
      new Set(),
      undefined,
      { customerText: "¿cuánto cuesta el blanqueamiento dental?" }
    );
    expect(files.length).toBeGreaterThan(0);
  });
});
