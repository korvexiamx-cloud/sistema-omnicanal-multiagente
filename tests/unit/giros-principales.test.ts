import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, FEATURED_BUSINESS_TYPES } from "@/lib/business-types";
import { hasGiroTemplate } from "@/lib/giro-agent-templates";

/**
 * Los 10 giros principales (venta de agentes de IA, doctores y psicólogos, dentistas, venta de casas, venta de autos, agencias
 * de viajes, venta de cursos, salón y barbería, taller y tienda). Para el CRM son lo mismo: vender productos o servicios y
 * agendar con uno o varios especialistas. Aquí solo se fija que el administrador los muestre primero y que todos tengan
 * plantilla de agente propia.
 */
describe("giros principales", () => {
  it("son 10, con ids únicos, nombres únicos y todos existen en el catálogo de giros", () => {
    expect(FEATURED_BUSINESS_TYPES).toHaveLength(10);
    expect(new Set(FEATURED_BUSINESS_TYPES.map((f) => f.id)).size).toBe(10);
    expect(new Set(FEATURED_BUSINESS_TYPES.map((f) => f.label)).size).toBe(10);
    const known = new Set(BUSINESS_TYPES.map((b) => b.id));
    for (const f of FEATURED_BUSINESS_TYPES) expect(known.has(f.id), f.id).toBe(true);
  });

  it("todos traen plantilla de agente propia (arrancan con una base, no con la genérica)", () => {
    for (const f of FEATURED_BUSINESS_TYPES) expect(hasGiroTemplate(f.id), f.id).toBe(true);
  });

  it("los giros que abarcan varias profesiones lo dicen en su nombre", () => {
    const label = (id: string) => FEATURED_BUSINESS_TYPES.find((f) => f.id === id)!.label;
    expect(label("salud")).toBe("Doctores y psicólogos");
    expect(label("dentista")).toBe("Dentistas y clínicas dentales");
  });

  it("la venta de agentes de IA existe como giro, con su brief del negocio", () => {
    const g = BUSINESS_TYPES.find((b) => b.id === "agentes_ia")!;
    expect(g.label).toBe("Venta de agentes de IA");
    expect(g.utilities.map((u) => u.id)).toContain("brief-negocio");
  });
});
