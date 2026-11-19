import { describe, expect, it } from "vitest";
import { buildServiceMenu, servicesMatchingText, type MenuService } from "@/server/agenda/service-menu";

/**
 * Con muchos servicios, si el cliente ya dijo algo que coincide con unos pocos («una limpieza»), se le muestran ESOS en vez de
 * las áreas del catálogo. Sin vocabulario de giro: coincide por las palabras distintivas de los nombres.
 */

const HEADER = "¿Qué servicio te gustaría agendar?";
const svc = (name: string, category: string | null = null, durationMinutes = 45): MenuService => ({ name, durationMinutes, category });

/** Una lista de precios completa (muchos servicios, varias áreas), con nombres parecidos entre sí. */
const clinica: MenuService[] = [
  svc("Limpieza dental", "Prevención"),
  svc("Limpieza con flúor", "Prevención"),
  svc("Limpieza promoción", "Prevención"),
  svc("Limpieza profunda", "Periodoncia"),
  svc("Limpieza y profilaxis (periodoncia)", "Periodoncia"),
  svc("Limpieza con flúor (niños)", "Odontopediatría"),
  svc("Blanqueamiento + limpieza (promoción)", "Estética"),
  svc("Retiro de brackets sin limpieza", "Ortodoncia"),
  svc("Retiro de brackets con limpieza", "Ortodoncia"),
  svc("Blanqueamiento dental", "Estética"),
  svc("Blanqueamiento casero", "Estética"),
  svc("Ortodoncia (brackets)", "Ortodoncia"),
  svc("Consulta de ortodoncia", "Ortodoncia"),
  svc("Extracción de muelas", "Cirugía"),
  svc("Extracción infantil", "Odontopediatría"),
  svc("Resina dental", "Restaurativa"),
  svc("Corona dental", "Prostodoncia"),
  svc("Valoración dental", "Consulta"),
  svc("Endodoncia", "Endodoncia"),
  svc("Implante dental", "Cirugía"),
];

describe("servicesMatchingText", () => {
  it("«una limpieza» trae los que EMPIEZAN con esa palabra, no los que la mencionan de pasada", () => {
    const r = servicesMatchingText(clinica, "Quiero agendar una limpieza el viernes para mi esposa, su cel es 6861234567").map((s) => s.name);
    expect(r).toContain("Limpieza dental");
    expect(r).toContain("Limpieza con flúor");
    expect(r).not.toContain("Retiro de brackets sin limpieza");
    expect(r).not.toContain("Blanqueamiento + limpieza (promoción)");
    // El nombre más corto primero.
    expect(r[0]).toBe("Limpieza dental");
  });

  it("si solo la mencionan de pasada (nadie empieza con la palabra), salen todos los que la traen", () => {
    const r = servicesMatchingText(clinica, "quiero algo de brackets").map((s) => s.name);
    expect(r).toEqual(expect.arrayContaining(["Ortodoncia (brackets)", "Retiro de brackets sin limpieza", "Retiro de brackets con limpieza"]));
  });

  it("entiende el plural y no confunde con palabras comunes del negocio («dental»)", () => {
    expect(servicesMatchingText(clinica, "necesito unas limpiezas").map((s) => s.name)).toContain("Limpieza dental");
    // Una palabra que está en más de la mitad de los nombres («dental») no distingue a ninguno.
    const casiTodos = [svc("Resina dental"), svc("Corona dental"), svc("Puente dental"), svc("Carilla dental"), svc("Férula dental"), svc("Implante dental"), svc("Limpieza"), svc("Consulta")];
    expect(servicesMatchingText(casiTodos, "quiero algo dental")).toEqual([]);
  });

  it("sin coincidencia, o sin texto, vacío", () => {
    expect(servicesMatchingText(clinica, "quiero agendar una cita")).toEqual([]);
    expect(servicesMatchingText(clinica, "hola")).toEqual([]);
    expect(servicesMatchingText(clinica, null)).toEqual([]);
    expect(servicesMatchingText([], "limpieza")).toEqual([]);
  });

  it("ignora los números y las palabras cortas", () => {
    expect(servicesMatchingText(clinica, "mi cel es 6861234567 y es para el 12")).toEqual([]);
  });
});

describe("buildServiceMenu con muchos servicios", () => {
  it("si dijo «una limpieza», muestra esos servicios (no las áreas) y conserva el encabezado y las líneas ➡️", () => {
    const txt = buildServiceMenu({ header: HEADER, services: clinica, customerText: "Quiero agendar una limpieza el viernes" });
    expect(txt.startsWith(HEADER)).toBe(true);
    expect(txt).toContain("Estos coinciden con lo que buscas");
    expect(txt).toContain("➡️ Limpieza dental (45 min)");
    expect(txt).not.toContain("Tenemos servicios en estas áreas");
    expect(txt).not.toContain("Retiro de brackets");
  });

  it("si coinciden más de 8, lista 8 y avisa cuántos más hay", () => {
    const muchas = [...Array.from({ length: 12 }, (_, i) => svc(`Limpieza tipo ${i + 1}`, "Prevención")), ...Array.from({ length: 24 }, (_, i) => svc(`Otro ${i + 1}`, "Otros"))];
    const txt = buildServiceMenu({ header: HEADER, services: muchas, customerText: "una limpieza por favor" });
    expect(txt.match(/➡️/g)).toHaveLength(8);
    expect(txt).toContain("…y 4 más");
  });

  it("si nombró un ÁREA, sigue mostrando los servicios del área", () => {
    const txt = buildServiceMenu({ header: HEADER, services: clinica, customerText: "algo de ortodoncia" });
    expect(txt).toContain("📂 Ortodoncia");
    expect(txt).not.toContain("Estos coinciden");
  });

  it("si no dijo nada reconocible, sigue preguntando el área", () => {
    const txt = buildServiceMenu({ header: HEADER, services: clinica, customerText: "quiero agendar una cita" });
    expect(txt).toContain("Tenemos servicios en estas áreas");
    expect(txt).toContain("➡️ Prevención (3)");
  });

  it("con pocos servicios no cambia nada: los lista todos", () => {
    const pocos = [svc("Corte", null, 30), svc("Tinte", null, 90)];
    expect(buildServiceMenu({ header: HEADER, services: pocos, customerText: "un corte" })).toBe(`${HEADER}\n➡️ Corte (30 min)\n➡️ Tinte (90 min)`);
  });
});
