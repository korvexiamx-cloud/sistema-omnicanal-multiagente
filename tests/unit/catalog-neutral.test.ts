import { describe, expect, it } from "vitest";
import {
  CATALOG_KINDS,
  CATALOG_KIND_META,
  catalogFieldLabel,
  catalogFieldMeta,
  cleanAttributes,
  kindMeta,
  humanizeAttrKey,
  normalizeAttrKey,
  resolveKind,
} from "@/lib/catalog-kinds";
import { MAX_PRICE_CENTS, parseMoneyField } from "@/lib/money";
import { BodyTooLargeError, readBodyCapped } from "@/lib/read-body";
import { renderCatalogCaption } from "@/server/catalog/caption";
import { renderCatalog } from "@/server/ai/prompts";
import type { schema } from "@/lib/db";

type CatalogItem = typeof schema.catalogItem.$inferSelect;
const item = (o: Partial<CatalogItem>): CatalogItem =>
  ({
    id: "cat_1", organizationId: "org_1", kind: "producto", name: "Artículo", description: null, category: null,
    priceCents: 100000, offerPriceCents: null, taxRateBp: null, currency: "MXN", imageMime: null, videoMime: null,
    linkUrl: null, stock: null, attributes: null, available: true, bookable: false, invoiceable: true,
    createdAt: new Date(), updatedAt: new Date(), ...o,
  }) as CatalogItem;

describe("secciones del catálogo", () => {
  it("ninguna clave trae llaves ni comillas, y no se repiten clave ni etiqueta dentro de una sección", () => {
    for (const k of CATALOG_KINDS) {
      const fields = CATALOG_KIND_META[k].fields;
      for (const f of fields) expect(f.key, `${k}.${f.key}`).toBe(normalizeAttrKey(f.key));
      expect(new Set(fields.map((f) => f.key)).size, `claves de ${k}`).toBe(fields.length);
      expect(new Set(fields.map((f) => f.label.toLowerCase())).size, `etiquetas de ${k}`).toBe(fields.length);
    }
  });

  it("hay exactamente 20 secciones, con sus ids estables, abiertas a todo negocio", () => {
    expect([...CATALOG_KINDS]).toEqual([
      "producto", "servicio", "vehiculo", "inmueble", "viaje", "plataforma", "dispositivo", "curso", "evento",
      "suscripcion", "alimento", "hospedaje", "financiero", "salud", "flores", "belleza", "mascotas",
      "automotriz", "construccion", "otro",
    ]);
    expect(CATALOG_KINDS).toHaveLength(20);
  });

  it("cada sección trae etiqueta, singular, emoji, descripción y campos con clave limpia (sin llaves ni comillas)", () => {
    for (const k of CATALOG_KINDS) {
      const m = CATALOG_KIND_META[k];
      expect(m.label.trim(), k).not.toBe("");
      expect(m.singular.trim(), k).not.toBe("");
      expect(m.emoji, k).not.toBe("");
      expect(m.description.trim().length, k).toBeGreaterThan(10);
      expect(Array.isArray(m.priceUnits), k).toBe(true);
      expect(m.fields.length, k).toBeGreaterThan(0);
      for (const f of m.fields) {
        expect(f.label.trim(), `${k}.${f.key}`).not.toBe("");
        expect(f.key, `${k}.${f.key}`).toMatch(/^[a-z0-9_]+$/);
      }
    }
  });

  it("las claves que antes se guardaron sucias (dimensiones, condicion, etiquetas…) existen limpias", () => {
    expect(humanizeAttrKey("{'dimensiones'}")).toBe("Dimensiones");
    expect(catalogFieldMeta("condicion", "producto")).toBeDefined();
    expect(catalogFieldMeta("etiquetas", "servicio")).toBeDefined();
    expect(catalogFieldMeta("{'motor'}", "vehiculo")?.label).toBe("Motor");
  });

  it("los ejemplos de las secciones son neutros (sin ciudades ni clientes reales)", () => {
    const all = JSON.stringify(CATALOG_KIND_META).toLowerCase();
    for (const w of ["mexicali", "cachanilla", "karla", "10 de mayo"]) expect(all, w).not.toContain(w);
  });

  it("«paquete» (de una versión anterior) se ve como suscripción sin tocar datos", () => {
    expect(kindMeta("paquete")).toBe(CATALOG_KIND_META.suscripcion);
    expect(resolveKind("paquete")).toBe("suscripcion");
    expect(resolveKind("desconocida")).toBe("otro");
    expect(resolveKind("viaje")).toBe("viaje");
  });

  it("la ficha y el prompt usan cualquier sección sin conocer ninguna en particular", () => {
    for (const k of CATALOG_KINDS) {
      const it = item({ kind: k, attributes: { [CATALOG_KIND_META[k].fields[0]!.key]: "Valor X" } });
      expect(renderCatalogCaption(it)).toContain(`${CATALOG_KIND_META[k].singular}: Artículo`);
      expect(renderCatalogCaption(it)).toContain("Valor X");
      expect(renderCatalog([it])).toContain("Valor X");
    }
  });

  it("«Otro» sigue al final", () => {
    expect(CATALOG_KINDS[CATALOG_KINDS.length - 1]).toBe("otro");
  });

  it("una sección que ya no existe cae en «Otro» sin romper", () => {
    expect(kindMeta("seccion_retirada")).toBe(CATALOG_KIND_META.otro);
    expect(kindMeta(null)).toBe(CATALOG_KIND_META.otro);
    expect(kindMeta("servicio")).toBe(CATALOG_KIND_META.servicio);
  });
});

describe("claves de atributos", () => {
  it("acepta la forma corrupta y la limpia", () => {
    expect(normalizeAttrKey("{'garantia'}")).toBe("garantia");
    expect(catalogFieldMeta("{'garantia'}")?.label).toBe("Garantía");
    expect(catalogFieldMeta("garantia")?.label).toBe("Garantía");
  });

  it("cleanAttributes normaliza, prefiere la limpia con valor y conserva los campos libres", () => {
    expect(cleanAttributes({ "{'garantia'}": "2 años", marca: "Marca C", campo_propio: "Valor" })).toEqual({
      garantia: "2 años", marca: "Marca C", campo_propio: "Valor",
    });
    expect(cleanAttributes({ "{'garantia'}": "viejo", garantia: "nuevo" }).garantia).toBe("nuevo");
    expect(cleanAttributes({ "{'garantia'}": "viejo", garantia: "" }).garantia).toBe("viejo");
    expect(cleanAttributes(null)).toEqual({});
  });

  it("un campo sin metadato tiene etiqueta legible (no desaparece)", () => {
    expect(catalogFieldLabel("campo_propio", "seccion_retirada")).toBe("Campo propio");
  });
});

describe("ficha y prompt con datos guardados antes", () => {
  it("la ficha muestra campos libres, claves corruptas y secciones retiradas", () => {
    const text = renderCatalogCaption(
      item({ kind: "seccion_retirada" as never, attributes: { campo_propio: "Valor A", "{'garantia'}": "2 años", color: "Rojo" } })
    );
    expect(text).toContain("Campo propio: Valor A");
    expect(text).toContain("Garantía: 2 años");
    expect(text).toContain("Color / variantes: Rojo");
    expect(text).toContain("Artículo: Artículo"); // singular de «Otro»
  });

  it("el prompt del agente no se rompe con una sección retirada", () => {
    expect(() => renderCatalog([item({ kind: "seccion_retirada" as never, attributes: { "{'garantia'}": "1 año" } })])).not.toThrow();
    expect(renderCatalog([item({ kind: "seccion_retirada" as never, attributes: { "{'garantia'}": "1 año" } })])).toContain("Garantía: 1 año");
  });
});

describe("precio del formulario", () => {
  it.each([
    ["1500", 150000],
    ["1,500", 150000],
    ["$1500", 150000],
    ["$1,500.50", 150050],
    ["1.500,50", 150050],
    ["1 500", 150000],
    ["99.5", 9950],
    ["0", 0],
  ])("%s → %s centavos", (input, cents) => {
    expect(parseMoneyField(input)).toEqual({ ok: true, cents });
  });

  it("vacío es «sin precio», no un error", () => {
    expect(parseMoneyField("  ")).toEqual({ ok: true, cents: null });
  });

  it.each(["abc", "$", "-5", "12abc", "1e5", "99999999999"])("%s se rechaza con mensaje", (input) => {
    const r = parseMoneyField(input, "El precio");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/^El precio/);
  });

  it("el tope cabe en el integer de Postgres", () => {
    expect(MAX_PRICE_CENTS).toBeLessThan(2_147_483_647);
  });
});

describe("cuerpo con tope", () => {
  const req = (body: Uint8Array | null, headers: Record<string, string> = {}) =>
    new Request("http://x/", { method: "POST", body, headers, duplex: "half" } as RequestInit);

  it("lee lo que cabe", async () => {
    const buf = await readBodyCapped(req(new Uint8Array(100)), 1000);
    expect(buf.byteLength).toBe(100);
  });

  it("rechaza por Content-Length sin leer el cuerpo", async () => {
    await expect(readBodyCapped({ headers: new Headers({ "content-length": "5000" }), body: null }, 1000)).rejects.toBeInstanceOf(
      BodyTooLargeError
    );
  });

  it("corta en streaming si el cuerpo pasa del tope aunque no declare tamaño", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled += 400;
        c.enqueue(new Uint8Array(400));
        if (pulled > 100_000) c.close();
      },
    });
    await expect(readBodyCapped({ headers: new Headers(), body: stream as unknown as ReadableStream<Uint8Array<ArrayBuffer>> }, 1000)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(pulled).toBeLessThan(5000);
  });
});
