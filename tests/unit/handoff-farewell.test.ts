import { describe, expect, it } from "vitest";
import { DEFAULT_HANDOFF_FAREWELL_TEXT } from "@/lib/ai-fallback";
import {
  COMPLAINT_FAREWELL_TEXT,
  SENSITIVE_DATA_FAREWELL_TEXT,
  SENSITIVE_NOTICE_TEXT,
  handoffFarewellFor,
  withSecurityNotice,
} from "@/lib/handoff-farewell";

describe("handoffFarewellFor", () => {
  it("sin texto o con un mensaje normal devuelve la despedida de siempre", () => {
    expect(handoffFarewellFor(undefined)).toBe(DEFAULT_HANDOFF_FAREWELL_TEXT);
    expect(handoffFarewellFor(null)).toBe(DEFAULT_HANDOFF_FAREWELL_TEXT);
    expect(handoffFarewellFor("   ")).toBe(DEFAULT_HANDOFF_FAREWELL_TEXT);
    expect(handoffFarewellFor("Lo quiero, ¿cómo lo aparto?")).toBe(DEFAULT_HANDOFF_FAREWELL_TEXT);
    expect(handoffFarewellFor("Quiero hablar con una persona")).toBe(DEFAULT_HANDOFF_FAREWELL_TEXT);
  });

  it("una queja lleva una disculpa breve", () => {
    expect(handoffFarewellFor("El trato que me dieron fue pésimo. Quiero hablar con un gerente.")).toBe(
      COMPLAINT_FAREWELL_TEXT
    );
    expect(handoffFarewellFor("Quiero poner una queja")).toBe(COMPLAINT_FAREWELL_TEXT);
    expect(handoffFarewellFor("mal servicio")).toBe(COMPLAINT_FAREWELL_TEXT);
  });

  it("si el cliente ofrece datos bancarios, se le pide no mandarlos por el chat", () => {
    expect(handoffFarewellFor("te mando mi tarjeta por aquí")).toBe(SENSITIVE_DATA_FAREWELL_TEXT);
    expect(handoffFarewellFor("mi contraseña es 1234")).toBe(SENSITIVE_DATA_FAREWELL_TEXT);
    expect(handoffFarewellFor("mi clabe es 012345678901234567")).toBe(SENSITIVE_DATA_FAREWELL_TEXT);
    expect(handoffFarewellFor("4111 1111 1111 1111")).toBe(SENSITIVE_DATA_FAREWELL_TEXT);
  });

  it("un teléfono de 10 dígitos no se confunde con una tarjeta", () => {
    expect(handoffFarewellFor("Llámame al 6861234567")).toBe(DEFAULT_HANDOFF_FAREWELL_TEXT);
  });

  it("los datos bancarios tienen prioridad sobre la queja", () => {
    expect(handoffFarewellFor("fue pésimo, te mando mi tarjeta")).toBe(SENSITIVE_DATA_FAREWELL_TEXT);
  });
});

describe("withSecurityNotice", () => {
  const modelo = "Una persona de nuestro equipo te atenderá por este mismo chat.";

  it("antepone el aviso cuando el cliente ofreció datos bancarios", () => {
    expect(withSecurityNotice(modelo, "te mando mi tarjeta por aquí")).toBe(`${SENSITIVE_NOTICE_TEXT} ${modelo}`);
  });

  it("no duplica el aviso si la despedida del modelo ya lo trae", () => {
    const yaAvisa = "Por seguridad no me envíes tu tarjeta. Te atiende una persona.";
    expect(withSecurityNotice(yaAvisa, "te mando mi tarjeta")).toBe(yaAvisa);
  });

  it("no cambia nada sin datos bancarios ni sin despedida", () => {
    expect(withSecurityNotice(modelo, "lo quiero, ¿cómo lo aparto?")).toBe(modelo);
    expect(withSecurityNotice(modelo, undefined)).toBe(modelo);
    expect(withSecurityNotice(undefined, "mi tarjeta")).toBeUndefined();
    expect(withSecurityNotice("", "mi tarjeta")).toBe("");
  });
});
