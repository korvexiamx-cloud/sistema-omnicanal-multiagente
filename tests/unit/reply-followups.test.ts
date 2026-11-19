import { describe, expect, it } from "vitest";
import { agentActionSchema, outgoingText } from "@/server/ai/actions";

const schema = agentActionSchema({ agenda: false, pagos: false });

describe("reply con mensajes adicionales (followUps)", () => {
  it("acepta hasta 5 mensajes extra y los conserva en orden", () => {
    const r = schema.parse({ action: "reply", text: "Opciones:", followUps: ["Casa A", "Casa B"] });
    expect(r.action === "reply" && r.followUps).toEqual(["Casa A", "Casa B"]);
  });
  it("rechaza más de 5", () => {
    expect(schema.safeParse({ action: "reply", text: "x", followUps: ["a", "b", "c", "d", "e", "f"] }).success).toBe(false);
  });
  it("outgoingText incluye los mensajes extra para los guardias", () => {
    const r = schema.parse({ action: "reply", text: "Hola", followUps: ["Adiós"] });
    expect(outgoingText(r)).toBe("Hola\n\nAdiós");
  });
});
