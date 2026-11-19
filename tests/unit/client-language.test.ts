import { describe, expect, it } from "vitest";
import { looksEnglish } from "@/lib/client-language";
import { buildAgentSystemPrompt, CLIENT_ENGLISH_RULE } from "@/server/ai/prompts";
import type { schema } from "@/lib/db";

const profile = {
  id: "agp_1",
  organizationId: "org_1",
  enabled: true,
  name: "Asistente",
  responseLength: "normal",
  useEmojis: false,
  promptMode: "structured",
  rawPrompt: null,
  customMessages: null,
  neverSilent: false,
} as unknown as typeof schema.agentProfile.$inferSelect;

describe("looksEnglish (idioma del cliente, decidido por código)", () => {
  it("reconoce mensajes claramente en inglés", () => {
    expect(looksEnglish("Hi, do you have a beach package for 4 people?")).toBe(true);
    expect(looksEnglish("Hello! I am looking for a beach vacation for 2 people in December. What do you have?")).toBe(true);
    expect(looksEnglish("How much is the trip for two?")).toBe(true);
  });

  it("un mensaje en español nunca activa nada", () => {
    expect(looksEnglish("Hola, buenas tardes. Quiero ir a la playa con mi pareja en diciembre")).toBe(false);
    expect(looksEnglish("¿Cuánto cuesta el paquete a Cancún?")).toBe(false);
    expect(looksEnglish("¿Hay lugar para el paquete de playa el 15 de diciembre? ¿Me lo apartan?")).toBe(false);
    expect(looksEnglish("Buenas tardes, ¿me podría informar si tienen paquetes a Oaxaca? Somos mi esposa y yo.")).toBe(false);
  });

  it("ante la duda devuelve false", () => {
    expect(looksEnglish("ok")).toBe(false);
    expect(looksEnglish("Hello")).toBe(false);
    expect(looksEnglish("")).toBe(false);
    expect(looksEnglish(null)).toBe(false);
    expect(looksEnglish(undefined)).toBe(false);
    expect(looksEnglish("Quiero un package for 4")).toBe(false);
    expect(looksEnglish("4111 1111 1111 1111")).toBe(false);
  });
});

describe("recordatorio de idioma en el prompt del agente", () => {
  const base = { profile, kb: [], stages: [{ name: "Nuevo" }] };

  it("con un cliente en inglés agrega el recordatorio, al final y antes de «JSON puro»", () => {
    const prompt = buildAgentSystemPrompt({ ...base, clientLanguage: "en" });
    expect(prompt).toContain("IDIOMA DE ESTE MENSAJE");
    expect(prompt.indexOf(CLIENT_ENGLISH_RULE)).toBeGreaterThan(prompt.indexOf("SEGURIDAD"));
    expect(prompt.indexOf(CLIENT_ENGLISH_RULE)).toBeLessThan(prompt.lastIndexOf("- JSON puro"));
  });

  it("sin cliente en inglés el prompt queda exactamente igual que antes", () => {
    const sin = buildAgentSystemPrompt(base);
    const conUndefined = buildAgentSystemPrompt({ ...base, clientLanguage: undefined });
    expect(sin).not.toContain("IDIOMA DE ESTE MENSAJE");
    expect(conUndefined).toBe(sin);
  });

  it("la regla general de idioma sigue al inicio del prompt de todo agente", () => {
    expect(buildAgentSystemPrompt(base)).toContain("IDIOMA (regla dura");
  });
});
