import { describe, expect, it } from "vitest";
import { amountsInText, budgetFromFicha, budgetFromMessages, overBudgetNote } from "@/lib/budget";

describe("presupuesto que dijo el cliente", () => {
  it.each([
    ["Tengo aprox 3 millones de pesos", 3_000_000],
    ["No, muéstrame por favor, algo de unos 1.5 millones", 1_500_000],
    ["50 k", 50_000],
    ["tengo 50k", 50_000],
    ["hasta 120 mil", 120_000],
    ["mi presupuesto es de $40,000", 40_000],
    ["tengo 250000", 250_000],
  ])("%s", (text, expected) => {
    expect(budgetFromMessages([text])).toBe(expected);
  });

  it("no toma un año, una fecha ni un teléfono por presupuesto", () => {
    expect(budgetFromMessages(["quiero cita el 12 de octubre de 2026"])).toBeNull();
    expect(budgetFromMessages(["tengo 3 hijos"])).toBeNull();
    expect(budgetFromMessages(["hola buenas tardes"])).toBeNull();
  });

  it("amountsInText entiende millones, miles y pesos con comas", () => {
    expect(amountsInText("entre 2 millones y 3.5 millones")).toEqual([2_000_000, 3_500_000]);
    expect(amountsInText("$239,000")).toEqual([239_000]);
  });

  it("lee el presupuesto de la Ficha, venga como número o texto", () => {
    expect(budgetFromFicha({ Presupuesto: 50000 })).toBe(50_000);
    expect(budgetFromFicha({ presupuesto: "3000000" })).toBe(3_000_000);
    expect(budgetFromFicha({ presupuesto: "3 millones" })).toBe(3_000_000);
    expect(budgetFromFicha({ ciudad: "Ciudad A" })).toBeNull();
    expect(budgetFromFicha(null)).toBeNull();
  });

  it("toma el mensaje más reciente primero", () => {
    expect(budgetFromMessages(["mejor unos 2 millones", "tengo 3 millones"])).toBe(2_000_000);
  });
});

describe("aviso cuando lo que se muestra queda arriba del presupuesto", () => {
  it("Caso: 50 mil y un Alfa de $239,000", () => {
    const note = overBudgetNote(50_000, [{ name: "Producto Alfa 100", priceCents: 23_900_000 }]);
    expect(note).toContain("Producto Alfa 100");
    expect(note).toContain("$239,000");
    expect(note).toContain("$50,000");
  });

  it("Casas Neo: 1.5 millones y una de 1.85 M avisa; una de 1.15 M no", () => {
    expect(overBudgetNote(1_500_000, [{ name: "Casa en Los Naranjos", priceCents: 185_000_000 }])).toContain("Los Naranjos");
    expect(overBudgetNote(1_500_000, [{ name: "Casa en San Pedro", priceCents: 115_000_000 }])).toBeNull();
  });

  it("un poco arriba (hasta 15 %) todavía es «alrededor de»", () => {
    expect(overBudgetNote(1_000_000, [{ name: "Casa", priceCents: 110_000_000 }])).toBeNull();
  });

  it("sin presupuesto o sin precio no avisa", () => {
    expect(overBudgetNote(null, [{ name: "Casa", priceCents: 1 }])).toBeNull();
    expect(overBudgetNote(100_000, [{ name: "Casa", priceCents: null }])).toBeNull();
  });

  it("varios arriba: una sola línea", () => {
    const note = overBudgetNote(1_000_000, [
      { name: "A", priceCents: 300_000_000 },
      { name: "B", priceCents: 400_000_000 },
    ]);
    expect(note).toContain("A y B");
    expect(note!.split("\n")).toHaveLength(1);
  });
});
