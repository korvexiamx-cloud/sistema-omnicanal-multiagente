import { describe, expect, it } from "vitest";

import { resolveStage } from "@/server/ai/actions";
import { resolvePersona, PERSONAS } from "@/server/lab/personas";

describe("resolveStage con etapas personalizadas", () => {
  const stages = [
    { id: "1", name: "Cotización enviada" },
    { id: "2", name: "Visita agendada" },
  ];
  it("tolera acentos y mayúsculas omitidos por el modelo", () => {
    expect(resolveStage("cotizacion enviada", stages)?.id).toBe("1");
    expect(resolveStage("VISITA AGENDADA", stages)?.id).toBe("2");
  });
  it("sin coincidencia devuelve null", () => {
    expect(resolveStage("otra cosa", stages)).toBeNull();
    expect(resolveStage("", stages)).toBeNull();
  });
});

describe("Laboratorio neutro al giro", () => {
  it("rellena {producto} y ningún guion menciona a un negocio concreto", () => {
    for (const p of PERSONAS) {
      const r = resolvePersona(p, "Servicio A");
      const text = r.script.join(" ");
      expect(text).not.toContain("{producto}");
      expect(text).not.toMatch(/agente de ia|\bcrm\b|autos|wasap/i);
    }
    expect(resolvePersona(PERSONAS[0]!, null).script.join(" ")).toContain("lo que ofrecen");
  });
});
