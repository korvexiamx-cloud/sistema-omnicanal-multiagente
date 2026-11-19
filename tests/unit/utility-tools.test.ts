import { describe, expect, it } from "vitest";
import { isValidOdontogram, parseOdontogram, serializeOdontogram, summarizeOdontogram } from "@/lib/odontogram";
import { displayValue, validateValues, type FieldDef } from "@/lib/report-forms";
import {
  monthlyPayment,
  piecesPerSheet,
  toolDefaults,
  TOOL_IDS,
  UTILITY_TOOLS,
  type ToolValues,
} from "@/lib/utility-tools";

const run = (id: (typeof TOOL_IDS)[number], over: ToolValues = {}) => {
  const tool = UTILITY_TOOLS[id];
  return tool.compute({ ...toolDefaults(tool), ...over });
};
const val = (r: { label: string; value: string }[], label: RegExp) => r.find((x) => label.test(x.label))?.value;

describe("calculadoras: todas calculan con sus valores de partida", () => {
  it.each(TOOL_IDS)("%s devuelve resultados sin NaN", (id) => {
    const r = run(id);
    expect(r.length).toBeGreaterThan(0);
    for (const x of r) {
      expect(x.label).toBeTruthy();
      expect(x.value).not.toMatch(/NaN|Infinity/);
    }
  });

  it.each(TOOL_IDS)("%s no se rompe con todo en cero", (id) => {
    const tool = UTILITY_TOOLS[id];
    const zero: ToolValues = Object.fromEntries(tool.inputs.map((i) => [i.id, i.kind === "select" ? i.default : 0]));
    for (const x of tool.compute(zero)) expect(x.value).not.toMatch(/NaN|Infinity/);
  });
});

describe("cuentas conocidas", () => {
  it("madera: 1\" × 4\" × 10 pies = 3.33 pies tablares por pieza", () => {
    const r = run("madera", { grosor: 1, ancho: 4, largo: 3.048, piezas: 3, merma: 0, precio: 30 });
    expect(val(r, /por pieza/)).toBe("3.33");
    expect(val(r, /sin merma/)).toBe("10");
    expect(val(r, /Costo/)).toContain("300");
  });

  it("concreto: 5 × 4 m a 10 cm con 0 % de desperdicio = 2 m³", () => {
    const r = run("concreto", { largo: 5, ancho: 4, espesor: 10, desperdicio: 0, fc: "200" });
    expect(val(r, /Concreto necesario/)).toContain("2");
    expect(val(r, /Cemento/)).toContain("760"); // 2 m³ × 380 kg
  });

  it("pintura: 40 m² − 4 m², 2 manos a 10 m²/L = 7.2 litros", () => {
    const r = run("pintura");
    expect(val(r, /Pintura necesaria/)).toContain("7.2");
  });

  it("piso: 20 m² con 10 % de merma en piezas de 60 × 60 = 62 piezas", () => {
    const r = run("piso");
    expect(val(r, /^Piezas$/)).toBe("62");
  });

  it("block: 6 × 2.5 m − 2 m² con 5 % de merma = 171 piezas", () => {
    const r = run("block");
    expect(val(r, /Block/)).toContain("171");
  });

  it("margen: costo 100 con 30 % de margen = precio 142.86", () => {
    const r = run("margen");
    expect(val(r, /sin IVA/)).toContain("142.86");
  });

  it("IVA: desglosar 1,160 al 16 % = 1,000 + 160", () => {
    const r = run("iva", { modo: "desglosar", monto: 1160, tasa: "16" });
    expect(val(r, /Subtotal/)).toContain("1,000");
    expect(val(r, /IVA/)).toContain("160");
  });

  it("crédito: 12,000 a 12 meses con tasa 0 = 1,000 al mes", () => {
    expect(monthlyPayment(12000, 0, 12)).toBeCloseTo(1000, 6);
    expect(monthlyPayment(100000, 12, 12)).toBeCloseTo(8884.88, 1);
    expect(monthlyPayment(0, 12, 12)).toBe(0);
  });

  it("IMC: 70 kg y 170 cm = 24.2 (peso normal)", () => {
    const r = run("imc");
    expect(val(r, /^IMC$/)).toBe("24.2");
    expect(val(r, /Categoría/)).toBe("Peso normal");
  });

  it("imprenta: 9 × 5.5 cm caben 112 en un pliego de 90 × 64 y la pieza que no cabe se avisa", () => {
    expect(piecesPerSheet(90, 64, 9, 5.5)).toBe(16 * 7);
    expect(piecesPerSheet(10, 10, 20, 20)).toBe(0);
    const r = run("impresion", { w: 200, h: 200 });
    expect(r[0]!.value).toMatch(/no cabe/);
  });

  it("alimento de mascota: perro adulto de 10 kg con 3,600 kcal/kg", () => {
    const r = run("alimento-mascota");
    // RER = 70 × 10^0.75 ≈ 393.6; × 1.6 ≈ 629.8 kcal → ≈ 175 g/día
    expect(val(r, /Ración diaria/)).toContain("175");
  });
});

describe("odontograma", () => {
  it("ida y vuelta, ordenado por pieza", () => {
    const map = parseOdontogram("36:obturado,16:caries,18:ausente");
    expect(serializeOdontogram(map)).toBe("16:caries,18:ausente,36:obturado");
  });

  it("descarta piezas o estados inválidos y valida el texto completo", () => {
    expect(serializeOdontogram(parseOdontogram("99:caries,16:rarito,26:corona"))).toBe("26:corona");
    expect(isValidOdontogram("16:caries,26:corona")).toBe(true);
    expect(isValidOdontogram("")).toBe(true);
    expect(isValidOdontogram("16:caries,16:corona")).toBe(false);
    expect(isValidOdontogram("1:caries")).toBe(false);
    expect(isValidOdontogram("16:inventado")).toBe(false);
  });

  it("resume por estado", () => {
    expect(summarizeOdontogram("16:caries,26:caries,36:obturado")).toBe("Caries: 16, 26 · Obturado: 36");
    expect(summarizeOdontogram("")).toBe("Sin hallazgos registrados");
  });

  it("como campo de un informe: se normaliza, se rechaza lo inválido y se muestra el resumen", () => {
    const fields: FieldDef[] = [{ id: "odonto", type: "odontogram", label: "Odontograma" }];
    const ok = validateValues(fields, { odonto: "36:obturado,16:caries" }, { final: true });
    expect(ok.ok && ok.values.odonto).toBe("16:caries,36:obturado");
    const bad = validateValues(fields, { odonto: "16:rarito" }, { final: false });
    expect(bad.ok).toBe(false);
    const empty = validateValues(fields, {}, { final: true });
    expect(empty.ok && empty.values.odonto).toBeNull();
    expect(displayValue(fields[0]!, "16:caries")).toBe("Caries: 16");
  });
});
