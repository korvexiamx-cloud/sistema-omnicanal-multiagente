import { describe, expect, it } from "vitest";
import { areaNamedIn, areaRepliedOnly, buildServiceMenu, needsAreaMenu, SERVICE_MENU_FULL_LIMIT, type MenuService } from "@/server/agenda/service-menu";
import { mentionedAll, namesAnotherService } from "@/server/agenda/schedule-intent";

/**
 * Un negocio con decenas de servicios (lista de precios completa) no cabe en una sola lista de «¿qué servicio?»:
 * se pregunta primero el ÁREA (categoría del Catálogo). Sin vocabulario de giro: las áreas las pone el negocio.
 */

const HEADER = "¿Qué servicio te gustaría agendar?";
const svc = (name: string, category: string | null, durationMinutes = 60): MenuService => ({ name, durationMinutes, category });

const few = [svc("Corte", null, 30), svc("Tinte", null, 90)];
const many: MenuService[] = [
  ...Array.from({ length: 10 }, (_, i) => svc(`Limpieza ${i + 1}`, "Prevención", 45)),
  ...Array.from({ length: 8 }, (_, i) => svc(`Brackets ${i + 1}`, "Ortodoncia", 90)),
  svc("Consulta", "Diagnóstico", 30),
  svc("Sin área", null),
];

describe("menú de servicios", () => {
  it("con pocos servicios los lista todos, como siempre", () => {
    expect(needsAreaMenu(few.length)).toBe(false);
    expect(buildServiceMenu({ header: HEADER, services: few })).toBe(`${HEADER}\n➡️ Corte (30 min)\n➡️ Tinte (90 min)`);
  });

  it(`con más de ${SERVICE_MENU_FULL_LIMIT} pregunta primero el área, con cuántos servicios tiene cada una`, () => {
    expect(needsAreaMenu(many.length)).toBe(true);
    const txt = buildServiceMenu({ header: HEADER, services: many, customerText: "quiero agendar algo" });
    expect(txt.startsWith(HEADER)).toBe(true);
    expect(txt).toContain("➡️ Prevención (10)");
    expect(txt).toContain("➡️ Ortodoncia (8)");
    expect(txt).toContain("➡️ Otros (1)");
    expect(txt).not.toContain("Limpieza 1 (");
    expect(txt.length).toBeLessThan(600);
  });

  it("si el cliente nombra el área, lista solo sus servicios (acentos y mayúsculas no importan)", () => {
    const txt = buildServiceMenu({ header: HEADER, services: many, customerText: "Me interesa ORTODONCIA" });
    expect(txt).toContain("📂 Ortodoncia");
    expect(txt).toContain("➡️ Brackets 1 (90 min)");
    expect(txt).not.toContain("Limpieza");
    expect(buildServiceMenu({ header: HEADER, services: many, customerText: "prevencion por favor" })).toContain("📂 Prevención");
  });

  it("un área enorme se corta con aviso, sin pasar el límite del mensaje", () => {
    const big = Array.from({ length: 80 }, (_, i) => svc(`Servicio ${i + 1}`, "Todo"));
    const txt = buildServiceMenu({ header: HEADER, services: big, customerText: "todo" });
    expect(txt).toContain("…y 40 más");
    expect(txt.length).toBeLessThan(2500);
  });

  it("dos áreas nombradas o ninguna no eligen: se vuelve a preguntar el área", () => {
    expect(areaNamedIn(many, "ortodoncia y prevención")).toBeNull();
    expect(areaNamedIn(many, "hola")).toBeNull();
    expect(areaNamedIn(many, null)).toBeNull();
  });
});

describe("mentionedAll con servicios de nombre parecido (catálogo grande)", () => {
  const names = [
    "Extracción (adulto)",
    "Extracción (cirugía)",
    "Extracción (periodoncia)",
    "Extracción de tercer molar",
    "Retiro de torus",
    "Poste",
    "Retirar poste",
    "Ortodoncia (brackets)",
    "Limpieza dental",
  ];

  it("«extracción de tercer molar» es UN servicio, no todos los que empiezan con «extracción»", () => {
    expect(mentionedAll(names, "Quiero agendar una extracción de tercer molar hoy")).toEqual(["Extracción de tercer molar"]);
  });

  it("gana el más específico (poste dentro de «retirar poste»)", () => {
    expect(mentionedAll(names, "necesito retirar poste")).toEqual(["Retirar poste"]);
  });

  it("el nombre sin paréntesis sigue valiendo si es único", () => {
    expect(mentionedAll(names, "quiero ortodoncia y limpieza dental")).toEqual(["Ortodoncia (brackets)", "Limpieza dental"]);
  });

  it("dos servicios de verdad siguen contando como dos", () => {
    expect(mentionedAll(names, "limpieza dental y también retiro de torus")).toEqual(["Retiro de torus", "Limpieza dental"]);
  });
});

describe("contestar solo el área («Ortodoncia») aunque exista un servicio con ese nombre", () => {
  const menu: MenuService[] = [
    svc("Ortodoncia (brackets)", "Ortodoncia", 90),
    svc("Consulta de ortodoncia", "Ortodoncia", 45),
    ...Array.from({ length: 16 }, (_, i) => svc(`Limpieza ${i + 1}`, "Prevención", 45)),
  ];
  it("el mensaje es solo el área, con o sin relleno", () => {
    expect(areaRepliedOnly(menu, "Ortodoncia")).toBe("Ortodoncia");
    expect(areaRepliedOnly(menu, "el área de ortodoncia por favor")).toBe("Ortodoncia");
    expect(areaRepliedOnly(menu, "de prevención")).toBe("Prevención");
  });
  it("si dice más que el área, ya está pidiendo otra cosa", () => {
    expect(areaRepliedOnly(menu, "Consulta de ortodoncia mañana a las 10:00")).toBeNull();
    expect(areaRepliedOnly(menu, "quiero brackets")).toBeNull();
    expect(areaRepliedOnly(menu, null)).toBeNull();
  });
});

describe("namesAnotherService: una hora suelta tras la lista de OTRO servicio", () => {
  const names = ["Ortodoncia (brackets)", "Consulta de ortodoncia", "Limpieza dental"];
  it("pedir otro servicio no es elegir de la lista ofrecida", () => {
    expect(namesAnotherService(names, "Consulta de ortodoncia mañana a las 10:00", "Ortodoncia (brackets)")).toBe(true);
  });
  it("sin servicio nombrado, o el mismo que se ofreció, sí es elegir", () => {
    expect(namesAnotherService(names, "las 10:00 está bien", "Ortodoncia (brackets)")).toBe(false);
    expect(namesAnotherService(names, "ortodoncia brackets a las 10", "Ortodoncia (brackets)")).toBe(false);
    expect(namesAnotherService(names, "mañana a las 10", null)).toBe(false);
  });
  it("«consulta de ortodoncia» no cuenta también como «Ortodoncia (brackets)»", () => {
    expect(mentionedAll(names, "Consulta de ortodoncia mañana")).toEqual(["Consulta de ortodoncia"]);
  });
});
