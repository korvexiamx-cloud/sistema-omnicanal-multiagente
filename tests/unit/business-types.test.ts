import { describe, expect, it } from "vitest";
import {
  BUSINESS_TYPES,
  businessTypeById,
  isBusinessTypeId,
  utilitiesFor,
  utilityOf,
} from "@/lib/business-types";
import { fieldsSchema, templateInputSchema } from "@/lib/report-forms";
import { isToolId } from "@/lib/utility-tools";
import { navSections, NAV_SECTIONS } from "@/components/nav-config";

describe("giros del negocio y sus utilidades", () => {
  it("hay 41 giros con ids únicos (los 10 de siempre y los extra)", () => {
    expect(BUSINESS_TYPES).toHaveLength(41);
    expect(new Set(BUSINESS_TYPES.map((b) => b.id)).size).toBe(41);
    for (const id of ["salud", "belleza", "fitness", "restaurante", "inmobiliaria", "automotriz", "educacion", "comercio", "profesional", "turismo"]) {
      expect(isBusinessTypeId(id), id).toBe(true);
    }
  });

  it("los giros de la competencia están cubiertos (dentista, ferretería, veterinaria…)", () => {
    for (const id of ["dentista", "ferreteria", "veterinaria", "construccion", "nutricion", "psicologia", "optica", "hotel", "seguros"]) {
      expect(isBusinessTypeId(id), id).toBe(true);
    }
  });

  it("el dentista tiene odontograma y la ferretería calculadora de madera", () => {
    const dental = utilityOf("dentista", "historia-dental");
    expect(dental?.fields.some((fld) => fld.type === "odontogram")).toBe(true);
    expect(utilityOf("ferreteria", "madera")?.tool).toBe("madera");
  });

  it("cada calculadora referida existe y no trae campos de formato", () => {
    for (const b of BUSINESS_TYPES) {
      for (const u of b.utilities.filter((x) => x.tool)) {
        expect(isToolId(u.tool), `${b.id}/${u.id}`).toBe(true);
        expect(u.fields, `${b.id}/${u.id}`).toEqual([]);
      }
    }
  });

  it("cada giro tiene utilidades, y sus ids y nombres no se repiten dentro del giro", () => {
    for (const b of BUSINESS_TYPES) {
      expect(b.utilities.length, b.id).toBeGreaterThanOrEqual(2);
      expect(new Set(b.utilities.map((u) => u.id)).size, b.id).toBe(b.utilities.length);
      expect(new Set(b.utilities.map((u) => u.name.toLowerCase())).size, b.id).toBe(b.utilities.length);
    }
  });

  it("los campos de cada utilidad son un formato válido de Informes (son el formato que se crea)", () => {
    for (const b of BUSINESS_TYPES) {
      for (const u of b.utilities.filter((x) => !x.tool)) {
        const fields = fieldsSchema.safeParse(u.fields);
        expect(fields.success, `${b.id}/${u.id}: ${fields.success ? "" : JSON.stringify(fields.error.issues)}`).toBe(true);
        expect(templateInputSchema.safeParse({ name: u.name, description: u.description, fields: u.fields }).success).toBe(true);
      }
    }
  });

  it("hay exactamente los 41 giros acordados, con ids estables", () => {
    expect(BUSINESS_TYPES.map((b) => b.id).sort()).toEqual(
      [
        "salud", "belleza", "fitness", "restaurante", "inmobiliaria", "automotriz", "educacion", "comercio", "profesional", "turismo",
        "dentista", "nutricion", "psicologia", "asistente_medico", "optica", "farmacia", "veterinaria", "mascotas", "barberia",
        "club_deportivo", "construccion", "ferreteria", "contabilidad", "juridico", "credito_hipotecario", "creditos",
        "servicios_financieros", "seguros", "marketing", "contenido", "foto_video", "floreria", "panaderia", "salon_eventos",
        "hotel", "imprenta", "mudanzas", "taller_mecanico", "servicios_domicilio", "tintoreria", "agentes_ia",
      ].sort()
    );
  });

  it("un giro es SOLO utilidades: no trae valores de partida para el agente ni textos de prompt", () => {
    for (const b of BUSINESS_TYPES) {
      expect(Object.keys(b).sort(), b.id).toEqual(["examples", "id", "label", "utilities"]);
    }
  });

  it("busca por id y rechaza lo desconocido", () => {
    expect(businessTypeById("salud")?.label).toBe("Salud");
    expect(businessTypeById("nada")).toBeNull();
    expect(businessTypeById(null)).toBeNull();
    expect(isBusinessTypeId("fitness")).toBe(true);
    expect(isBusinessTypeId("Fitness")).toBe(false);
    expect(isBusinessTypeId(3)).toBe(false);
    expect(utilitiesFor("nada")).toEqual([]);
    expect(utilityOf("salud", "receta")?.name).toBe("Receta");
    expect(utilityOf("salud", "rutina")).toBeNull();
  });
});

describe("menú: sección Utilidades", () => {
  it("sin giro el menú es el de siempre", () => {
    expect(navSections(null)).toBe(NAV_SECTIONS);
    expect(navSections("desconocido")).toBe(NAV_SECTIONS);
  });

  it("con giro aparece UTILIDADES justo debajo de Agente de IA, como UN ítem (las utilidades son pestañas)", () => {
    const sections = navSections("salud");
    const ids = sections.map((s) => s.id);
    expect(ids.indexOf("utilidades")).toBe(ids.indexOf("inteligencia") + 1);
    const sec = sections.find((s) => s.id === "utilidades")!;
    expect(sec.label).toBe("Utilidades");
    expect(sec.items.map((i) => i.href)).toEqual(["/utilidades"]);
    // La ve quien ve Informes (cada utilidad es un formato de Informes).
    expect(sec.items.every((i) => i.page === "informes")).toBe(true);
    expect(sections).toHaveLength(NAV_SECTIONS.length + 1);
  });
});
