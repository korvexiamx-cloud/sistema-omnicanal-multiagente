import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, FEATURED_BUSINESS_TYPES, businessTypeById } from "@/lib/business-types";
import { GIRO_PLUS, insertFields, withPlus } from "@/lib/business-types-plus";
import { f } from "@/lib/business-type-kit";
import { fieldsSchema, templateInputSchema } from "@/lib/report-forms";
import { KNOWN_UTILITY_ICONS } from "@/components/utilidades/utility-icon";
import { UtilityOverview, type OverviewUtility } from "@/components/utilidades/utility-overview";

const giro = (id: string) => businessTypeById(id)!;
const formatos = (id: string) => giro(id).utilities.filter((u) => !u.tool);

describe("insertFields", () => {
  const base = [f.t("a", "A"), f.t("b", "B"), f.t("c", "C")];
  it("inserta después del campo indicado, en orden", () => {
    expect(insertFields(base, "a", [f.t("x", "X"), f.t("y", "Y")]).map((x) => x.id)).toEqual(["a", "x", "y", "b", "c"]);
  });
  it("sin campo (o con uno que no existe) agrega al final", () => {
    expect(insertFields(base, undefined, [f.t("x", "X")]).map((x) => x.id)).toEqual(["a", "b", "c", "x"]);
    expect(insertFields(base, "zzz", [f.t("x", "X")]).map((x) => x.id)).toEqual(["a", "b", "c", "x"]);
  });
  it("no modifica la lista original", () => {
    insertFields(base, "a", [f.t("x", "X")]);
    expect(base).toHaveLength(3);
  });
});

describe("los 10 giros principales, completos", () => {
  it("cada uno trae formatos nuevos además de los que ya tenía", () => {
    for (const { id } of FEATURED_BUSINESS_TYPES) {
      expect(GIRO_PLUS[id]?.add?.length ?? 0, id).toBeGreaterThanOrEqual(2);
    }
  });

  it("todos los formatos (nuevos y ampliados) son válidos, sin ids repetidos y con al menos 5 campos que se llenan", () => {
    for (const { id } of FEATURED_BUSINESS_TYPES) {
      for (const u of formatos(id)) {
        const r = fieldsSchema.safeParse(u.fields);
        expect(r.success, `${id}/${u.id}: ${r.success ? "" : r.error.issues.map((i) => i.message).join("; ")}`).toBe(true);
        expect(templateInputSchema.safeParse({ name: u.name, description: u.description, fields: u.fields }).success, `${id}/${u.id}`).toBe(true);
        expect(u.fields.filter((x) => x.type !== "heading").length, `${id}/${u.id}`).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it("los nombres de las utilidades no se repiten dentro del giro (las plantillas se identifican por nombre)", () => {
    for (const { id } of FEATURED_BUSINESS_TYPES) {
      const names = giro(id).utilities.map((u) => u.name.toLowerCase());
      expect(new Set(names).size, id).toBe(names.length);
      const ids = giro(id).utilities.map((u) => u.id);
      expect(new Set(ids).size, id).toBe(ids.length);
    }
  });

  it("ningún formato que ya existía cambió de nombre ni de id (no se duplican las plantillas de los negocios)", () => {
    const antes: Record<string, string[]> = {
      salud: ["Historial clínico", "Receta", "Plan de tratamiento"],
      dentista: ["Historia clínica dental", "Plan de tratamiento dental", "Control de ortodoncia", "Receta dental"],
      inmobiliaria: ["Búsqueda del cliente", "Visita a propiedad"],
      automotriz: ["Ficha del vehículo", "Orden de servicio"],
      turismo: ["Reserva", "Ficha de evento"],
      educacion: ["Expediente del alumno", "Seguimiento académico"],
      belleza: ["Ficha del cliente", "Historial de servicios"],
      taller_mecanico: ["Orden de servicio", "Inspección de recepción", "Próximo servicio"],
      comercio: ["Pedido o apartado", "Garantía y devolución"],
    };
    for (const [id, nombres] of Object.entries(antes)) {
      const actuales = giro(id).utilities.map((u) => u.name);
      for (const n of nombres) expect(actuales, `${id}: ${n}`).toContain(n);
    }
  });

  it("los formatos que ya existían ahora tienen más campos", () => {
    const cuantos = (g: string, u: string) => giro(g).utilities.find((x) => x.id === u)!.fields.length;
    expect(cuantos("salud", "historial-clinico")).toBeGreaterThan(12);
    expect(cuantos("inmobiliaria", "visita")).toBeGreaterThan(5);
    expect(cuantos("inmobiliaria", "busqueda")).toBeGreaterThan(8);
    expect(cuantos("automotriz", "ficha-vehiculo")).toBeGreaterThan(8);
    expect(cuantos("educacion", "seguimiento-academico")).toBeGreaterThan(5);
    expect(cuantos("belleza", "historial-servicios")).toBeGreaterThan(6);
    expect(cuantos("comercio", "pedido")).toBeGreaterThan(7);
    expect(cuantos("turismo", "reserva")).toBeGreaterThan(6);
  });

  it("los campos nuevos quedan donde tienen sentido (signos vitales entre los antecedentes y la consulta)", () => {
    const ids = giro("salud").utilities.find((u) => u.id === "historial-clinico")!.fields.map((x) => x.id);
    expect(ids.indexOf("hv")).toBeGreaterThan(ids.indexOf("medicamentos"));
    expect(ids.indexOf("hv")).toBeLessThan(ids.indexOf("h2"));
  });

  it("doctores incluye psicología y el salón incluye el historial de cortes de barbería, sin repetir nombres", () => {
    const salud = giro("salud").utilities.map((u) => u.id);
    expect(salud).toEqual(expect.arrayContaining(["historia-psicologica", "nota-sesion", "plan-terapeutico"].filter((id) => BUSINESS_TYPES.find((b) => b.id === "psicologia")!.utilities.some((u) => u.id === id))));
    expect(giro("salud").utilities.length).toBeGreaterThan(giro("psicologia").utilities.length);
    const salon = giro("belleza").utilities.map((u) => u.name);
    expect(salon).toContain("Historial de cortes");
    expect(new Set(salon.map((n) => n.toLowerCase())).size).toBe(salon.length);
  });

  it("la venta de agentes de IA trae propuesta, seguimiento de implementación y un brief más completo", () => {
    const ids = giro("agentes_ia").utilities.map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["brief-negocio", "propuesta-comercial", "seguimiento-implementacion"]));
    expect(giro("agentes_ia").utilities.find((u) => u.id === "brief-negocio")!.fields.length).toBeGreaterThan(9);
  });

  it("withPlus no cambia un giro sin ampliaciones", () => {
    const otro = BUSINESS_TYPES.find((b) => !GIRO_PLUS[b.id])!;
    expect(withPlus(otro, BUSINESS_TYPES)).toBe(otro);
  });
});

describe("íconos de las utilidades", () => {
  it("todo ícono que usa el registro de giros se dibuja (ninguno cae al ícono de documento por omisión)", () => {
    const known = new Set(KNOWN_UTILITY_ICONS);
    const faltan = new Set<string>();
    for (const b of BUSINESS_TYPES) for (const u of b.utilities) if (!known.has(u.icon)) faltan.add(u.icon);
    expect([...faltan]).toEqual([]);
  });
});

describe("resumen de las herramientas", () => {
  const utilities: OverviewUtility[] = [
    { id: "historial-clinico", name: "Historial clínico", description: "Motivo, exploración y plan.", icon: "stethoscope", kind: "formato", fields: 18 },
    { id: "receta", name: "Receta", description: "Medicamentos e indicaciones.", icon: "pill", kind: "formato", fields: 7 },
    { id: "imc", name: "Índice de masa corporal (IMC)", description: "Peso y talla.", icon: "heart", kind: "calculadora", fields: 0 },
  ];
  const html = renderToStaticMarkup(createElement(UtilityOverview, { giro: "Doctores y psicólogos", examples: "Médicos, psicólogos", utilities }));

  it("muestra el giro, sus ejemplos y cuántas herramientas, formatos y calculadoras hay", () => {
    expect(html).toContain("Doctores y psicólogos");
    expect(html).toContain("Médicos, psicólogos");
    expect(html).toContain("Herramientas");
    expect(html).toMatch(/>3<\/dd>/);
    expect(html).toMatch(/>2<\/dd>/);
    expect(html).toMatch(/>1<\/dd>/);
  });

  it("una tarjeta por herramienta, con enlace a su pestaña y el número de campos del formato", () => {
    for (const u of utilities) {
      expect(html).toContain(`href="/utilidades/${u.id}"`);
      expect(html).toContain(u.name);
    }
    expect(html).toContain("18 campos");
    expect(html).toContain("7 campos");
    expect(html).toContain("Cálculo en el momento");
  });

  it("separa formatos de calculadoras y suma los campos", () => {
    expect(html).toContain('<section aria-label="Formatos"');
    expect(html).toContain('<section aria-label="Calculadoras"');
    expect(html).toContain("25 campos en total");
  });

  it("con una sola herramienta usa el singular y no pinta un grupo vacío", () => {
    const solo = renderToStaticMarkup(
      createElement(UtilityOverview, { giro: "Tienda de productos", examples: "", utilities: [utilities[2]!] })
    );
    expect(solo).toContain(">Herramienta<");
    expect(solo).not.toContain('<section aria-label="Formatos"');
    expect(solo).toContain('<section aria-label="Calculadoras"');
  });
});
