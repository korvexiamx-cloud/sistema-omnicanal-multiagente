import { describe, expect, it } from "vitest";
import {
  DEFAULT_STAFF_CONFIG,
  matchStaffTopics,
  parseStaffConfig,
  renderStaffAnswer,
  staffHelpText,
  STAFF_TOPICS,
} from "@/lib/staff-config";

const def = (id: string) => STAFF_TOPICS.find((t) => t.id === id)!;
const ids = (text: string, cfg = DEFAULT_STAFF_CONFIG) => matchStaffTopics(text, cfg).map((d) => d.id);

describe("matchStaffTopics", () => {
  it("reconoce cada consulta", () => {
    expect(ids("¿Qué citas de hoy hay?")).toEqual(["citas_hoy"]);
    expect(ids("citas de mañana")).toEqual(["citas_manana"]);
    expect(ids("clientes nuevos?")).toEqual(["clientes_nuevos"]);
    expect(ids("cuántos clientes activos tenemos")).toEqual(["clientes_activos"]);
    expect(ids("qué servicios hay")).toEqual(["servicios"]);
  });

  it("«mis citas» gana sobre «citas de hoy»", () => {
    expect(ids("mis citas de hoy")).toEqual(["mis_citas"]);
  });

  it("puede pedir varias a la vez", () => {
    expect(ids("citas de hoy y clientes nuevos")).toEqual(["citas_hoy", "clientes_nuevos"]);
  });

  it("no responde a lo que no es una consulta, o es muy largo", () => {
    expect(ids("hola")).toEqual([]);
    expect(ids("")).toEqual([]);
    expect(ids("quiero que me ayudes a redactar un mensaje largo para un cliente que está molesto por el servicio de ayer y de hoy")).toEqual([]);
  });

  it("respeta casillas apagadas y palabras propias", () => {
    const cfg = parseStaffConfig({ topics: { citas_hoy: { enabled: false }, servicios: { keywords: ["que vendemos"] } } });
    expect(ids("citas de hoy", cfg)).toEqual([]);
    expect(ids("qué servicios hay", cfg)).toEqual([]);
    expect(ids("¿qué vendemos?", cfg)).toEqual(["servicios"]);
  });
});

describe("renderStaffAnswer", () => {
  it("rellena la plantilla con los datos", () => {
    const t = renderStaffAnswer(def("citas_hoy"), DEFAULT_STAFF_CONFIG, { fecha: "2026-10-08", lista: ["10:00 Ana", "11:00 Luis"] });
    expect(t).toContain("2026-10-08");
    expect(t).toContain("— 2:");
    expect(t).toContain("• 10:00 Ana\n• 11:00 Luis");
  });

  it("sin datos usa el texto de «nada que mostrar»", () => {
    expect(renderStaffAnswer(def("citas_hoy"), DEFAULT_STAFF_CONFIG, { lista: [] })).toBe("No hay citas para hoy.");
  });

  it("usa la plantilla propia del negocio", () => {
    const cfg = parseStaffConfig({ topics: { clientes_activos: { template: "Llevamos {total} clientes 🎉" } } });
    expect(renderStaffAnswer(def("clientes_activos"), cfg, { total: 12 })).toBe("Llevamos 12 clientes 🎉");
  });

  it("una variable desconocida queda vacía, no se inventa", () => {
    const cfg = parseStaffConfig({ topics: { clientes_activos: { template: "Hay {total} y {otro}" } } });
    expect(renderStaffAnswer(def("clientes_activos"), cfg, { total: 3 })).toBe("Hay 3 y");
  });
});

describe("configuración", () => {
  it("lo guardado inválido cae a los valores por defecto", () => {
    expect(parseStaffConfig({ fallback: "otro" })).toEqual(DEFAULT_STAFF_CONFIG);
    expect(parseStaffConfig(null)).toEqual(DEFAULT_STAFF_CONFIG);
  });

  it("ayuda: lista las consultas activas", () => {
    const cfg = parseStaffConfig({ fallback: "fixed", topics: { servicios: { enabled: false } } });
    const t = staffHelpText(cfg);
    expect(t).toContain("Citas de hoy");
    expect(t).not.toContain("Servicios y catálogo");
  });
});
