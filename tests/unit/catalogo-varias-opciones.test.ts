import { describe, expect, it } from "vitest";
import { collectMediaFiles, priceCardText } from "@/server/ai/pipeline";
import { condenseCards, MAX_OPTION_CARDS } from "@/server/catalog/media-files";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(id: string, name: string, priceCents: number, withPhoto: boolean): CatalogItem {
  return {
    id, organizationId: "org_1", kind: "servicio", name, description: `${name} completo, con todo lo que incluye.`, category: null,
    priceCents, offerPriceCents: null, taxRateBp: null, currency: "MXN",
    imageMime: withPhoto ? "image/jpeg" : null, videoMime: null, linkUrl: null, stock: null, attributes: {},
    available: true, bookable: false, videoCall: false, invoiceable: true, createdAt: new Date(), updatedAt: new Date(),
  } as CatalogItem;
}

const FOTOS = [item("a", "Auto A", 25_000_000, true), item("b", "Auto B", 30_000_000, true), item("c", "Auto C", 35_000_000, true)];
const SIN_FOTO = [item("p1", "Plan chico", 59_900, false), item("p2", "Plan mediano", 119_900, false), item("p3", "Plan grande", 229_900, false)];

describe("varias opciones con foto: pie de una línea", () => {
  const texto = "Te muestro Auto A, Auto B y Auto C 😊";
  const files = () => collectMediaFiles(texto, FOTOS.map((i) => i.id), [], FOTOS, new Set(), undefined, undefined, true);

  it("con 3 salen las 3 fotos, cada una con una sola línea de nombre y precio", () => {
    const f = files();
    expect(f).toHaveLength(3);
    expect(f.every((x) => x.caption && !x.caption.includes("completo, con todo"))).toBe(true);
    expect(f[1]!.caption).toBe("• Auto B — $300,000.00");
  });

  it("si el cliente pide detalle (no compacto) salen las fichas completas", () => {
    const f = collectMediaFiles(texto, FOTOS.map((i) => i.id), [], FOTOS, new Set(), undefined, undefined, false);
    expect(f.some((x) => x.caption?.includes("completo, con todo"))).toBe(true);
  });

  it("un solo artículo conserva su ficha corta", () => {
    const f = collectMediaFiles("Te muestro Auto A", ["a"], [], FOTOS, new Set(), undefined, undefined, true);
    expect(f).toHaveLength(1);
    expect(f[0]!.caption).toContain("Auto A");
    expect(f[0]!.caption).not.toBe("• Auto A — $250,000.00");
  });

  it("tope: con más de 4 opciones solo salen las primeras 4", () => {
    const muchas = Array.from({ length: 6 }, (_, n) => item(`m${n}`, `Auto ${n}`, 100_000 * (n + 1), true));
    const f = collectMediaFiles(muchas.map((i) => i.name).join(", "), muchas.map((i) => i.id), [], muchas, new Set(), undefined, undefined, true);
    expect(f.length).toBeLessThanOrEqual(MAX_OPTION_CARDS);
    expect(f.length).toBeGreaterThan(1);
  });

  it("condenseCards no toca archivos sin ficha ni un solo artículo", () => {
    const solo = [{ assetId: "x", mime: "image/jpeg" }];
    expect(condenseCards(solo)).toEqual(solo);
  });
});

describe("varias opciones sin foto: lista de una línea", () => {
  it("pregunta de precio con 3 planes: lista los 3 y pregunta de cuál quiere más", () => {
    const t = priceCardText("Claro 😊 Tenemos el Plan chico, el Plan mediano y el Plan grande.", "precio de los planes", SIN_FOTO, true);
    expect(t).toContain("• Plan chico — $599.00");
    expect(t).toContain("• Plan mediano — $1,199.00");
    expect(t).toContain("• Plan grande — $2,299.00");
    expect(t).toContain("¿De cuál quieres más información?");
  });

  it("si el texto ya trae el precio de los 3, no se repite la lista", () => {
    const t = priceCardText("Plan chico $599, Plan mediano $1,199 y Plan grande $2,299.", "precio", SIN_FOTO, true);
    expect(t).toBe("");
  });

  it("con más de 8 se listan 8 y se avisa cuántas faltan", () => {
    const muchos = Array.from({ length: 10 }, (_, n) => item(`s${n}`, `Servicio ${n}`, 10_000 * (n + 1), false));
    const t = priceCardText("Opciones: " + muchos.map((i) => i.name).join(", "), "precio", muchos, true);
    expect(t.match(/^• /gm)).toHaveLength(8);
    expect(t).toContain("(Y 2 opciones más.)");
  });
});
