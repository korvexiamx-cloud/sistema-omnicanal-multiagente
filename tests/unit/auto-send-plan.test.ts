import { describe, expect, it } from "vitest";
import { conceptFromFicha, resolveChargeCents, type CatalogPriceItem } from "@/server/payments/auto-send-plan";

const item = (over: Partial<CatalogPriceItem> = {}): CatalogPriceItem => ({
  name: "Servicio A",
  available: true,
  stock: null,
  priceCents: 80000,
  ...over,
});

describe("conceptFromFicha", () => {
  it("lee lo que compra con claves genéricas, sin importar el giro", () => {
    expect(conceptFromFicha({ servicio: " Servicio A " })).toBe("Servicio A");
    expect(conceptFromFicha({ Producto: "Ramo de rosas" })).toBe("Ramo de rosas");
    expect(conceptFromFicha({ paquete: "Boda 100 personas", giro: "salón" })).toBe("Boda 100 personas");
  });
  it("sin clave reconocida o sin texto devuelve null", () => {
    expect(conceptFromFicha({ giro: "tienda" })).toBeNull();
    expect(conceptFromFicha({ servicio: 5 })).toBeNull();
    expect(conceptFromFicha(null)).toBeNull();
  });
});

describe("resolveChargeCents", () => {
  const base = { leadCurrency: null, defaultCurrency: "MXN" };

  it("el monto del trato manda sobre el catálogo", () => {
    expect(resolveChargeCents({ ...base, leadAmountCents: 150000, concept: "Servicio A", catalog: [item()] })).toEqual({
      amountCents: 150000,
      currency: "MXN",
    });
  });

  it("sin monto usa el precio del artículo con ese nombre (oferta e IVA incluidos)", () => {
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: "servicio A", catalog: [item()] })?.amountCents).toBe(80000);
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: "Servicio A", catalog: [item({ offerPriceCents: 60000 })] })?.amountCents).toBe(60000);
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: "Servicio A", catalog: [item({ taxRateBp: 1600 })] })?.amountCents).toBe(92800);
  });

  it("cuando el monto sale del catálogo, devuelve qué artículo se cobra (cualquier giro)", () => {
    const giros = [
      { concept: "Limpieza dental", name: "Limpieza dental" },
      { concept: "Sedán 2020", name: "Sedán 2020" },
      { concept: "Ramo de rosas", name: "Ramo de rosas" },
      { concept: "Comida corrida", name: "Comida corrida" },
    ];
    for (const g of giros) {
      const r = resolveChargeCents({ ...base, leadAmountCents: null, concept: g.concept, catalog: [item({ id: `cat_${g.name}`, name: g.name })] });
      expect(r?.catalogItemId).toBe(`cat_${g.name}`);
    }
  });

  it("si el monto viene del trato, no se ata a ningún artículo", () => {
    const r = resolveChargeCents({ ...base, leadAmountCents: 150000, concept: "Servicio A", catalog: [item({ id: "cat_1" })] });
    expect(r?.catalogItemId).toBeUndefined();
  });

  it("no adivina: sin concepto, sin coincidencia, repetido, agotado o sin precio no cobra", () => {
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: null, catalog: [item()] })).toBeNull();
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: "Servicio D", catalog: [item()] })).toBeNull();
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: "Servicio A", catalog: [item(), item()] })).toBeNull();
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: "Servicio A", catalog: [item({ stock: 0 })] })).toBeNull();
    expect(resolveChargeCents({ ...base, leadAmountCents: null, concept: "Servicio A", catalog: [item({ priceCents: null })] })).toBeNull();
  });
});
