import { describe, expect, it } from "vitest";
import { collectMediaFiles, priceCardText } from "@/server/ai/pipeline";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(id: string, name: string, priceCents: number, withPhoto: boolean): CatalogItem {
  return {
    id, organizationId: "org_1", kind: "servicio", name, description: `${name} completo.`, category: null,
    priceCents, offerPriceCents: null, taxRateBp: null, currency: "MXN",
    imageMime: withPhoto ? "image/jpeg" : null, videoMime: null, linkUrl: null, stock: null, attributes: {},
    available: true, bookable: false, videoCall: false, invoiceable: true, createdAt: new Date(), updatedAt: new Date(),
  } as CatalogItem;
}

const CON_FOTO = [item("p1", "Plan chico", 59_900, true), item("p2", "Plan mediano", 119_900, true), item("p3", "Plan grande", 229_900, true)];
const SIN_FOTO = [item("s1", "Plan chico", 59_900, false), item("s2", "Plan mediano", 119_900, false), item("s3", "Plan grande", 229_900, false)];
// El modelo promete «los planes» pero solo nombra dos.
const TEXTO = "Perfecto, aquí están los planes: el Plan chico y el Plan mediano 😊";

describe("«precio» sin nombrar artículo en un catálogo chico: salen TODAS las opciones", () => {
  it("con foto: sin la regla salen 2; con ella salen los 3", () => {
    const sin = collectMediaFiles(TEXTO, ["p1", "p2"], [], CON_FOTO, new Set(), undefined, { customerText: "cuanto cuesta" }, true);
    const con = collectMediaFiles(TEXTO, ["p1", "p2"], [], CON_FOTO, new Set(), undefined, { customerText: "cuanto cuesta", all: true }, true);
    expect(sin).toHaveLength(2);
    expect(con).toHaveLength(3);
    expect(con.map((f) => f.caption).join("\n")).toContain("• Plan grande — $2,299.00");
  });

  it("sin foto: la lista trae los 3 aunque el texto nombre solo 2", () => {
    const t = priceCardText(TEXTO, "cuanto cuesta", SIN_FOTO, true, true);
    expect(t).toContain("• Plan chico — $599.00");
    expect(t).toContain("• Plan mediano — $1,199.00");
    expect(t).toContain("• Plan grande — $2,299.00");
  });

  it("catálogo grande (más de 4): no se fuerza ninguna opción extra", () => {
    // Quien llama calcula `all` con shouldListPrices; aquí se comprueba que sin `all` el texto manda.
    const muchos = Array.from({ length: 6 }, (_, n) => item(`g${n}`, `Producto ${n}`, 10_000 * (n + 1), false));
    expect(priceCardText("Te recomiendo el Producto 1", "precio", muchos, true, false)).not.toContain("Producto 5");
  });
});
