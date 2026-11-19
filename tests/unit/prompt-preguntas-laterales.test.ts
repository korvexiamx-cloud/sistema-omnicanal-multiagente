import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** El prompt del núcleo (sin giro) obliga a contestar las preguntas laterales sin dato en vez de ignorarlas. */
describe("regla de preguntas laterales sin dato", () => {
  it("está en las reglas duras del prompt y no menciona ningún giro", () => {
    const src = readFileSync("src/server/ai/prompts.ts", "utf8");
    const i = src.indexOf("Preguntas laterales en medio de otro trámite");
    expect(i).toBeGreaterThan(0);
    const regla = src.slice(i, i + 520);
    expect(regla).toContain("NUNCA las ignores");
    expect(regla).toContain("ask_owner");
    expect(regla).not.toMatch(/dent|cl[ií]nica|auto|casa|viaje/i);
  });

  it("precio sin decir qué: pregunta cuál le interesa, no lo deja en «lo confirmo»", () => {
    const src = readFileSync("src/server/ai/prompts.ts", "utf8");
    const i = src.indexOf("PRECIO SIN DECIR QUÉ");
    expect(i).toBeGreaterThan(0);
    const regla = src.slice(i, i + 560);
    expect(regla).toContain("NO uses ask_owner");
    expect(regla).toContain("cuál le interesa");
    expect(regla).not.toMatch(/dent|cl[ií]nica|auto|casa|viaje/i);
  });

  it("reembolsos y reclamos: atiende lo pedido y no responde con una lista de servicios", () => {
    const src = readFileSync("src/server/ai/prompts.ts", "utf8");
    const i = src.indexOf("REEMBOLSOS, DEVOLUCIONES Y RECLAMOS");
    expect(i).toBeGreaterThan(0);
    const regla = src.slice(i, i + 640);
    expect(regla).toContain("atiende ESO");
    expect(regla).toContain("NUNCA le contestes con una lista de servicios");
    expect(regla).toContain("No inventes plazos");
    expect(regla).not.toMatch(/dent|cl[ií]nica|auto|casa|viaje/i);
  });

  it("varias preguntas en un mensaje: contesta cada una y corrige premisas falsas", () => {
    const src = readFileSync("src/server/ai/prompts.ts", "utf8");
    const i = src.indexOf("VARIAS PREGUNTAS EN UN MENSAJE");
    expect(i).toBeGreaterThan(0);
    const regla = src.slice(i, i + 520);
    expect(regla).toContain("contesta CADA una");
    expect(regla).toContain("premisa falsa");
  });

  it("fuera de tema o pedidos indebidos: no escala, redirige con amabilidad y rechaza lo ilegal", () => {
    const src = readFileSync("src/server/ai/prompts.ts", "utf8");
    const i = src.indexOf("FUERA DE TEMA O PEDIDOS INDEBIDOS");
    expect(i).toBeGreaterThan(0);
    const regla = src.slice(i, i + 640);
    expect(regla).toContain("NO escales ni uses ask_owner");
    expect(regla).toContain("rechaza con claridad lo ilegal");
    expect(regla).toContain("contéstala");
  });

  it("fuera de tema incluye recomendar a otros negocios o profesionales", () => {
    const src = readFileSync("src/server/ai/prompts.ts", "utf8");
    const i = src.indexOf("FUERA DE TEMA O PEDIDOS INDEBIDOS");
    expect(i).toBeGreaterThan(0);
    expect(src.slice(i, i + 400)).toContain("recomendar a OTROS negocios o profesionales");
  });
});
