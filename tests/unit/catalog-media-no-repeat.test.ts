import { describe, expect, it } from "vitest";
import { resolveMediaFiles, collectMediaFiles } from "@/server/ai/pipeline";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

function item(overrides: Partial<CatalogItem>): CatalogItem {
  return {
    id: "cat_1",
    organizationId: "org_1",
    kind: "suscripcion",
    name: "Paquete Alfa Todo Incluido",
    description: null,
    category: null,
    priceCents: 1250000,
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

/**
 * El modelo sigue citando el mismo `[id:...]` en `mediaRefs` turno tras turno
 * al recapitular una reserva ya en curso (visto en vivo: la ficha con
 * foto/video se reenviaba una y otra vez en la misma conversación de
 * Telegram). `autoDetectCatalogMedia` ya respetaba `alreadySentCatalogIds`
 * por texto; `resolveMediaFiles` (la vía explícita de `mediaRefs`) no lo
 * hacía.
 */
describe("no repetir la ficha de catálogo ya enviada", () => {
  const catalog = [item({})];

  it("resolveMediaFiles: un mediaRef ya enviado no vuelve a adjuntarse", () => {
    const fresh = resolveMediaFiles(["cat_1"], [], catalog, "texto", new Set());
    expect(fresh.length).toBeGreaterThan(0);

    const repeated = resolveMediaFiles(
      ["cat_1"],
      [],
      catalog,
      "texto",
      new Set(["cat_1"])
    );
    expect(repeated).toEqual([]);
  });

  it("collectMediaFiles: el mismo comportamiento de punta a punta", () => {
    const repeated = collectMediaFiles(
      "Para la reserva con los nombres: Juan, Maria",
      ["cat_1"],
      [],
      catalog,
      new Set(["cat_1"])
    );
    expect(repeated).toEqual([]);
  });
});
