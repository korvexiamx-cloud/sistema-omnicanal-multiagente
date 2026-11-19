import { describe, expect, it } from "vitest";
import { AgentAction, degradeAction } from "@/server/ai/actions";

describe("move_stage sin etapa", () => {
  it("valida el esquema y degrada a la respuesta del modelo", () => {
    const parsed = AgentAction.parse({ action: "move_stage", reply: "Hola" });
    expect(degradeAction(parsed)).toEqual({ action: "reply", text: "Hola" });
  });
});

describe("salvageReply", () => {
  it("rescata el texto de una salida que no cumple el esquema", async () => {
    const { salvageReply } = await import("@/server/ai/actions");
    expect(salvageReply({ action: "book_slot", reply: " Hola " })).toEqual({
      action: "reply",
      text: "Hola",
    });
    expect(salvageReply({ action: "handoff" })).toBeNull();
    expect(salvageReply("x")).toBeNull();
  });
});

describe("guardia anti-repetición", () => {
  it("detecta textos idénticos ignorando acentos, mayúsculas y emojis", async () => {
    const { normalizeForRepeat, outgoingText } = await import("@/server/ai/actions");
    expect(normalizeForRepeat("¡Perfecto! 😊 Cuéntame")).toBe(
      normalizeForRepeat("perfecto cuentame")
    );
    expect(outgoingText({ action: "reply", text: "Hola" })).toBe("Hola");
    expect(outgoingText({ action: "none" })).toBeNull();
  });
});

describe("isNearRepeat", () => {
  it("atrapa repeticiones con cambios mínimos y deja pasar textos distintos", async () => {
    const { isNearRepeat } = await import("@/server/ai/actions");
    const a =
      "Entiendo, la atención al cliente es clave. Un Agente de IA puede ayudarte a responder consultas frecuentes y conseguir reservas. ¿Cuántos mensajes recibes al día?";
    const b =
      "La atención al cliente es clave. Un Agente de IA puede ayudarte a responder consultas frecuentes y conseguir reservas. ¿Cuántos mensajes recibes al día?";
    expect(isNearRepeat(a, b)).toBe(true);
    expect(
      isNearRepeat(a, "Cuéntame, ¿tus clientes te escriben más por WhatsApp o por Instagram?")
    ).toBe(false);
  });
});

describe("resolveOpenStage: el modelo solo mueve entre etapas abiertas", () => {
  const stages = [
    { id: "a", name: "Nuevo", kind: "open" as const },
    { id: "b", name: "Cotización", kind: "open" as const },
    { id: "c", name: "Cliente", kind: "won" as const },
    { id: "d", name: "Perdido", kind: "lost" as const },
  ];
  it("acepta una etapa abierta (sin importar acentos)", async () => {
    const { resolveOpenStage } = await import("@/server/ai/actions");
    expect(resolveOpenStage("cotizacion", stages)?.id).toBe("b");
  });
  it("rechaza ganada y perdida, cualquiera que sea su nombre", async () => {
    const { resolveOpenStage } = await import("@/server/ai/actions");
    expect(resolveOpenStage("Cliente", stages)).toBeNull();
    expect(resolveOpenStage("Perdido", stages)).toBeNull();
  });
});

describe("prompt: el modelo no ve ni mueve a etapas de cierre", () => {
  it("lista solo las etapas abiertas y no pide mover a «Perdido»", async () => {
    const { buildAgentSystemPrompt } = await import("@/server/ai/prompts");
    const prompt = buildAgentSystemPrompt({
      profile: {} as never,
      kb: [],
      stages: [
        { name: "Nuevo", kind: "open" },
        { name: "Cliente", kind: "won" },
        { name: "Perdido", kind: "lost" },
      ],
    } as never);
    expect(prompt).toContain("Etapas del pipeline disponibles: Nuevo");
    expect(prompt).not.toContain("Nuevo | Cliente");
    expect(prompt).not.toMatch(/move_stage a "Perdido"/);
  });
});
