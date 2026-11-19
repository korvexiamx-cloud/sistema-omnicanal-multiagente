import { describe, expect, it } from "vitest";
import { buildAgentSystemPrompt } from "@/server/ai/prompts";
import { isValidEmail, normalizeMxPhone, validateAgentFicha } from "@/lib/ficha-validate";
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

describe("reglas base del agente (guía de buenas prácticas)", () => {
  const prompt = buildAgentSystemPrompt({ profile, kb: [], stages: [{ name: "Nuevo" }] });

  it("trae conversación, datos, seguridad y escalado en cualquier giro", () => {
    expect(prompt).toContain("saluda UNA sola vez");
    expect(prompt).toContain("UNA sola pregunta por mensaje");
    expect(prompt).toContain("NUNCA vuelvas a pedir un dato");
    expect(prompt).toContain("Teléfono = 10 dígitos");
    expect(prompt).toContain("nunca pidas ni aceptes contraseñas");
    expect(prompt).toContain("DOS intentos seguidos");
    expect(prompt).toContain("Una solicitud enviada NO es una operación confirmada");
  });

  it("también va con prompt libre (no depende de lo que escriba el dueño)", () => {
    const raw = buildAgentSystemPrompt({
      profile: { ...profile, promptMode: "raw", rawPrompt: "Eres Ana." } as typeof profile,
      kb: [],
      stages: [],
    });
    expect(raw).toContain("Eres Ana.");
    expect(raw).toContain("nunca pidas ni aceptes contraseñas");
  });
});

describe("validación de la Ficha que llena el agente", () => {
  it("normaliza teléfonos mexicanos a 10 dígitos", () => {
    expect(normalizeMxPhone("+52 686 123 4567")).toBe("6861234567");
    expect(normalizeMxPhone("52 1 686 123 4567")).toBe("6861234567");
    expect(normalizeMxPhone("686-123-45")).toBeNull();
  });

  it("valida correos", () => {
    expect(isValidEmail("ana@correo.com")).toBe(true);
    expect(isValidEmail("ana@correo")).toBe(false);
    expect(isValidEmail("ana correo.com")).toBe(false);
  });

  it("descarta teléfono/correo mal formados y respeta el resto", () => {
    const { ficha, rejected } = validateAgentFicha({
      telefono: "123",
      correo: "no-es-correo",
      ciudad: "Mexicali",
      whatsapp: "(686) 123 4567",
      email: "ana@correo.com",
    });
    expect(rejected.sort()).toEqual(["correo", "telefono"]);
    expect(ficha).toEqual({ ciudad: "Mexicali", whatsapp: "6861234567", email: "ana@correo.com" });
  });

  it("no toca claves ajenas a teléfono/correo ni valores no texto", () => {
    const { ficha, rejected } = validateAgentFicha({ telefono_fijo_extra: 5, presupuesto: "3000" });
    expect(rejected).toEqual([]);
    expect(ficha).toEqual({ telefono_fijo_extra: 5, presupuesto: "3000" });
  });
});
