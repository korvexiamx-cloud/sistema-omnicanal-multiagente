import { describe, expect, it } from "vitest";
import { agentActionSchema, degradeAction } from "@/server/ai/actions";

/**
 * send_payment_link no puede existir para el modelo si la instancia no tiene
 * Pagos encendido — mismo principio que agenda: lo que no existe, el modelo
 * ni siquiera puede nombrarlo.
 */
describe("agentActionSchema — send_payment_link", () => {
  it("sin pagos, la acción no es válida", () => {
    const schema = agentActionSchema({ agenda: false, pagos: false });
    const result = schema.safeParse({
      action: "send_payment_link",
      description: "Consulta",
      reply: "Aquí tienes tu link",
    });
    expect(result.success).toBe(false);
  });

  it("con pagos, la acción es válida sin amountCents (usa el del lead)", () => {
    const schema = agentActionSchema({ agenda: false, pagos: true });
    const result = schema.safeParse({
      action: "send_payment_link",
      description: "Consulta",
    });
    expect(result.success).toBe(true);
  });

  it("con pagos, amountCents debe ser un entero positivo si se manda", () => {
    const schema = agentActionSchema({ agenda: false, pagos: true });
    expect(
      schema.safeParse({
        action: "send_payment_link",
        description: "Consulta",
        amountCents: -100,
      }).success
    ).toBe(false);
    expect(
      schema.safeParse({
        action: "send_payment_link",
        description: "Consulta",
        amountCents: 50000,
      }).success
    ).toBe(true);
  });

  it("degradeAction convierte a reply/none cuando no se pudo ejecutar", () => {
    const withReply = degradeAction({
      action: "send_payment_link",
      description: "Consulta",
      reply: "Un momento, te confirmo el precio",
    });
    expect(withReply).toEqual({
      action: "reply",
      text: "Un momento, te confirmo el precio",
    });

    const withoutReply = degradeAction({
      action: "send_payment_link",
      description: "Consulta",
    });
    expect(withoutReply).toEqual({ action: "none" });
  });
});
