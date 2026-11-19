import { describe, expect, it } from "vitest";
import { greetingFromProfile, isPureGreeting } from "@/server/ai/greeting";

describe("isPureGreeting", () => {
  it("saludos solos", () => {
    for (const t of ["Hola", "hola!", "Buenas tardes", "Buenos días", "hola buenas", "Qué tal", "Hey", "holaaa"]) {
      expect(isPureGreeting(t), t).toBe(true);
    }
  });
  it("saludo con contenido no cuenta", () => {
    for (const t of ["Hola, quiero agendar una cita", "buenas, cuánto cuesta", "hola ¿dónde están?", "gracias", "", "sí"]) {
      expect(isPureGreeting(t), t).toBe(false);
    }
  });
});

describe("greetingFromProfile", () => {
  it("usa el campo si existe", () => {
    expect(greetingFromProfile({ greeting: " ¡Hola! ", rawPrompt: "x" })).toBe("¡Hola!");
  });
  it("lee el bloque del texto del comportamiento", () => {
    const raw = "Tono: cálido\n\nSaludo para conversaciones nuevas: ¡Hola! Soy Dani de Negocio Ejemplo, ¿en qué te ayudo?\n\nOtra cosa: x";
    expect(greetingFromProfile({ greeting: null, rawPrompt: raw })).toBe("¡Hola! Soy Dani de Negocio Ejemplo, ¿en qué te ayudo?");
  });
  it("el mensaje fijo «Saludo…» manda sobre el campo y el bloque heredados", () => {
    const customMessages = [
      { id: "cm_1", title: "Cuando piden cita", text: "otro" },
      { id: "cm_2", title: "Saludo de bienvenida", text: " ¡Hola! Soy Zoé 👋 " },
    ];
    expect(greetingFromProfile({ greeting: "viejo", rawPrompt: "x", customMessages })).toBe("¡Hola! Soy Zoé 👋");
    expect(greetingFromProfile({ greeting: "viejo", customMessages: [{ id: "a", title: "Despedida", text: "t" }] })).toBe("viejo");
  });
  it("sin saludo configurado devuelve null", () => {
    expect(greetingFromProfile({ greeting: null, rawPrompt: "Tono: cálido" })).toBeNull();
    expect(greetingFromProfile({})).toBeNull();
  });
});
