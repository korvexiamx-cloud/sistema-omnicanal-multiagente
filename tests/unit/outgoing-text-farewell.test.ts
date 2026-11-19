import { describe, expect, it } from "vitest";
import { outgoingText } from "@/server/ai/actions";

/**
 * outgoingText() es lo que usan las guardias (anti-silencio, anti-repetición,
 * anti-alucinación de políticas) para saber qué texto le va a llegar al
 * cliente. La acción "handoff" no trae "reply" -- su texto visible es
 * "farewell" -- y outgoingText no lo cubría: cualquier guardia posterior
 * veía `null` aunque el modelo sí le mandara algo (incluida una política
 * inventada) al cliente en la despedida.
 */
describe("outgoingText incluye el farewell de handoff", () => {
  it("handoff con farewell devuelve ese texto", () => {
    expect(
      outgoingText({ action: "handoff", farewell: "Te conecto con un asesor." })
    ).toBe("Te conecto con un asesor.");
  });

  it("handoff sin farewell devuelve null", () => {
    expect(outgoingText({ action: "handoff" })).toBeNull();
  });

  it("reply sigue devolviendo su text como antes", () => {
    expect(outgoingText({ action: "reply", text: "hola" })).toBe("hola");
  });

  it("assign_agent sigue devolviendo su reply como antes", () => {
    expect(
      outgoingText({ action: "assign_agent", agent: "Luisa", reply: "un momento" })
    ).toBe("un momento");
  });

  it("none devuelve null", () => {
    expect(outgoingText({ action: "none" })).toBeNull();
  });
});
