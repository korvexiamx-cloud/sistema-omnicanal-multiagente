import { describe, expect, it } from "vitest";
import { detectFollowupPause } from "@/server/ai/followup-intent";

describe("detectFollowupPause", () => {
  it.each([
    ["No me interesa, gracias", "declined"],
    ["Ya no quiero el servicio", "declined"],
    ["Por favor no me escriban más", "declined"],
    ["Estoy evaluando la propuesta", "evaluating"],
    ["Déjame pensarlo", "evaluating"],
    ["Por ahora no deseo proceder al pago", "evaluating"],
    ["no me mandes el link de pago todavía", "evaluating"],
  ])("%s → %s", (text, expected) => {
    expect(detectFollowupPause(text)).toBe(expected);
  });

  it.each(["Hola, ¿cuánto cuesta?", "Sí, me interesa", "¿Cómo pago?", "", null])(
    "no pausa: %s",
    (text) => {
      expect(detectFollowupPause(text)).toBeNull();
    }
  );
});
