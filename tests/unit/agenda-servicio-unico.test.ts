import { describe, expect, it } from "vitest";
import { soleService } from "@/server/agenda/schedule-intent";

/**
 * Regresión: con UN solo servicio activo el motor de agenda preguntaba igual «¿Qué servicio te gustaría agendar?»
 * con una lista de un elemento, y el cliente nunca llegaba a ver horarios (el Laboratorio lo marcaba en casi cada corrida).
 */
describe("soleService (un solo servicio activo)", () => {
  it("con uno solo, es ese", () => {
    const only = { name: "Visita guiada" };
    expect(soleService([only])).toBe(only);
  });

  it("con varios, no elige: hay que preguntar", () => {
    expect(soleService([{ name: "Visita guiada" }, { name: "Asesoría de crédito" }])).toBeNull();
  });

  it("sin servicios, no hay nada que elegir", () => {
    expect(soleService([])).toBeNull();
  });
});
