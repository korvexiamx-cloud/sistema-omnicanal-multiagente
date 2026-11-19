import { describe, expect, it } from "vitest";
import { menuLines, optionNamed, ordinalChoice } from "@/server/agenda/schedule-intent";

describe("menuLines · las opciones que mostró el menú, en orden", () => {
  it("lee las líneas con ➡️ y quita la marca", () => {
    const menu = "¿Qué servicio te gustaría agendar?\n➡️ Corte de cabello (30 min)\n➡️ Tinte completo (90 min)";
    expect(menuLines(menu)).toEqual(["Corte de cabello (30 min)", "Tinte completo (90 min)"]);
  });
  it("sin menú o sin texto, vacío", () => {
    expect(menuLines("Hola, ¿en qué te ayudo?")).toEqual([]);
    expect(menuLines(null)).toEqual([]);
  });
});

describe("ordinalChoice · contestar un menú por su posición", () => {
  const si: [string, number, number][] = [
    ["el primero", 2, 0],
    ["la primera", 3, 0],
    ["1", 3, 0],
    ["2", 3, 1],
    ["la segunda", 2, 1],
    ["el segundo", 3, 1],
    ["tercero", 3, 2],
    ["opción 2", 3, 1],
    ["opcion 1", 2, 0],
    ["número 3", 3, 2],
    ["quiero el primero", 2, 0],
    ["me quedo con la segunda", 2, 1],
    ["el último", 4, 3],
    ["la ultima", 2, 1],
    ["uno", 2, 0],
    ["dos por favor", 2, 1],
    ["el 2 porfa", 3, 1],
  ];
  for (const [t, n, esperado] of si) it(`«${t}» de ${n} → ${esperado + 1}`, () => expect(ordinalChoice(t, n)).toBe(esperado));

  const no: [string, number][] = [
    ["limpieza", 2],
    ["quiero una cita", 2],
    ["3", 2], // no existe la opción 3
    ["0", 2],
    ["el primero de la mañana por favor, si es posible con la doctora", 2], // dice más que la posición
    ["a las 5", 2],
    ["hola", 2],
    ["", 2],
  ];
  for (const [t, n] of no) it(`«${t}» de ${n} → no es una posición`, () => expect(ordinalChoice(t, n)).toBeNull());

  it("sin opciones, nada", () => expect(ordinalChoice("1", 0)).toBeNull());
});

describe("optionNamed · el nombre de la lista que encabeza la línea", () => {
  const nombres = ["Corte", "Corte de cabello", "Tinte completo"];
  it("gana el más específico y se ignora la duración", () => {
    expect(optionNamed("Corte de cabello (30 min)", nombres)).toBe("Corte de cabello");
    expect(optionNamed("Corte (15 min)", nombres)).toBe("Corte");
    expect(optionNamed("Tinte completo (90 min)", nombres)).toBe("Tinte completo");
  });
  it("ignora acentos y mayúsculas", () => {
    expect(optionNamed("TINTE COMPLETO (90 min)", nombres)).toBe("Tinte completo");
  });
  it("una línea que no corresponde a ningún nombre → null (decide el modelo)", () => {
    expect(optionNamed("Ortodoncia", nombres)).toBeNull();
    expect(optionNamed("Cortesía", nombres)).toBeNull();
  });
});
