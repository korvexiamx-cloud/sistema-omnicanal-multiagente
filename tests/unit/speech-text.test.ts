import { describe, expect, it } from "vitest";
import { toSpokenText } from "@/lib/ai/speech-text";

describe("toSpokenText", () => {
  it("dicta el dinero en pesos sin signo ni separador de miles", () => {
    expect(toSpokenText("Cuesta $1,500.00 MXN al mes")).toBe("Cuesta 1500 pesos al mes");
    expect(toSpokenText("Son $3,000 MXN")).toBe("Son 3000 pesos");
    expect(toSpokenText("Solo $499")).toBe("Solo 499 pesos");
  });

  it("dice los centavos cuando existen", () => {
    expect(toSpokenText("Total $1,250.50")).toBe("Total 1250 pesos con 50 centavos");
  });

  it("distingue dólares", () => {
    expect(toSpokenText("Cuesta $20 USD")).toBe("Cuesta 20 dólares");
    expect(toSpokenText("Cuesta US$20")).toBe("Cuesta 20 dólares");
  });

  it("quita emojis y adornos de Markdown", () => {
    expect(toSpokenText("¡Hola! 😊 Soy **Ana** ✨")).toBe("¡Hola! Soy Ana");
  });

  it("no deletrea enlaces ni correos", () => {
    expect(toSpokenText("Págalo aquí https://buy.stripe.com/abc123")).toBe(
      "Págalo aquí el enlace que te escribí"
    );
    expect(toSpokenText("Escríbeme a hola@example.com")).toBe(
      "Escríbeme a el correo que te escribí"
    );
  });

  it("lee porcentajes, más, 24/7 e IA", () => {
    expect(toSpokenText("Ahorra 30% con IA 24/7")).toBe(
      "Ahorra 30 por ciento con inteligencia artificial las 24 horas, los 7 días"
    );
    expect(toSpokenText("Agente + CRM")).toBe("Agente más C R M");
  });

  it("convierte saltos de línea y viñetas en pausas", () => {
    expect(toSpokenText("Incluye:\n- WhatsApp\n- Instagram")).toBe("Incluye: WhatsApp. Instagram");
  });

  it("deja intacto un texto normal", () => {
    expect(toSpokenText("Claro, con gusto te ayudo.")).toBe("Claro, con gusto te ayudo.");
  });
});
