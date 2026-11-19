import { describe, expect, it } from "vitest";
import {
  BUSINESS_TYPES,
  FEATURED_BUSINESS_TYPES,
  featuredBusinessTypes,
  isSelectableBusinessType,
  parseEnabledVerticals,
} from "@/lib/business-types";
import { hasGiroTemplate } from "@/lib/giro-agent-templates";
import { loyaltyThemeFor } from "@/lib/loyalty-themes";
import { MODULES, SUGGESTED_MODULES } from "@/modules";

describe("giros que ofrece cada instancia (VERTICALS_ENABLED)", () => {
  it("sin la variable, o sin ningún id válido, se ofrecen los 10 principales de siempre", () => {
    expect(parseEnabledVerticals(undefined)).toBeNull();
    expect(parseEnabledVerticals("")).toBeNull();
    expect(parseEnabledVerticals("   ")).toBeNull();
    expect(parseEnabledVerticals("no_existe, tampoco")).toBeNull();
    expect(featuredBusinessTypes(null)).toBe(FEATURED_BUSINESS_TYPES);
    expect(featuredBusinessTypes(undefined)).toBe(FEATURED_BUSINESS_TYPES);
  });

  it("con una lista, solo se ofrecen esos giros (en su orden de siempre) y los ids raros se ignoran", () => {
    const enabled = parseEnabledVerticals(" automotriz , dentista, dentista, inventado ");
    expect(enabled).toEqual(["automotriz", "dentista"]);
    // el orden es el de FEATURED_BUSINESS_TYPES, no el de la variable
    expect(featuredBusinessTypes(enabled).map((f) => f.id)).toEqual(["dentista", "automotriz"]);
  });

  it("un giro principal que no está en la lista deja de poder asignarse; uno de la lista, sí", () => {
    const enabled = parseEnabledVerticals("dentista");
    expect(isSelectableBusinessType("dentista", enabled)).toBe(true);
    expect(isSelectableBusinessType("automotriz", enabled)).toBe(false);
    // sin lista, todos los principales (comportamiento de siempre)
    expect(isSelectableBusinessType("automotriz")).toBe(true);
    // los giros que no son principales nunca se asignan, con o sin lista
    const legacy = BUSINESS_TYPES.find((b) => !FEATURED_BUSINESS_TYPES.some((f) => f.id === b.id));
    expect(legacy).toBeDefined();
    expect(isSelectableBusinessType(legacy!.id)).toBe(false);
    expect(isSelectableBusinessType(null)).toBe(false);
  });

  it("la lista solo acepta giros principales: un giro anterior no se «habilita» por la variable", () => {
    const legacy = BUSINESS_TYPES.find((b) => !FEATURED_BUSINESS_TYPES.some((f) => f.id === b.id))!;
    expect(parseEnabledVerticals(legacy.id)).toBeNull();
  });
});

/**
 * Contrato de un giro principal («paquete de giro»): lo que hace falta para venderlo. Si agregas uno, esta prueba te dice
 * qué piezas faltan; si quitas una pieza de uno existente, falla aquí y no en producción.
 */
describe("contrato de los giros principales", () => {
  for (const f of FEATURED_BUSINESS_TYPES) {
    describe(f.id, () => {
      const def = BUSINESS_TYPES.find((b) => b.id === f.id);

      it("está definido y trae utilidades propias (formatos o calculadoras)", () => {
        expect(def, `falta la definición del giro «${f.id}»`).toBeDefined();
        expect(def!.utilities.length).toBeGreaterThan(0);
        expect(def!.label.trim()).not.toBe("");
        expect(def!.examples.trim()).not.toBe("");
      });

      it("tiene plantilla de partida para el agente", () => {
        expect(hasGiroTemplate(f.id)).toBe(true);
      });

      it("la tarjeta de cliente frecuente siempre resuelve (diseño propio o el genérico)", () => {
        const t = loyaltyThemeFor(f.id);
        expect(t.icons.length).toBeGreaterThan(0);
        // si tiene diseño propio, es de este giro; si no, cae al genérico
        expect([f.id, null]).toContain(t.businessType);
      });
    });
  }

  it("los ids de utilidades no se repiten dentro de un giro", () => {
    for (const b of BUSINESS_TYPES) {
      const ids = b.utilities.map((u) => u.id);
      expect(new Set(ids).size, `utilidades repetidas en «${b.id}»`).toBe(ids.length);
    }
  });

  it("los módulos sugeridos existen y pertenecen a giros definidos", () => {
    const moduleIds = new Set(MODULES.map((m) => m.id));
    for (const [giro, mods] of Object.entries(SUGGESTED_MODULES)) {
      expect(BUSINESS_TYPES.some((b) => b.id === giro), `giro desconocido «${giro}»`).toBe(true);
      for (const m of mods) expect(moduleIds.has(m), `módulo desconocido «${m}»`).toBe(true);
    }
  });
});
