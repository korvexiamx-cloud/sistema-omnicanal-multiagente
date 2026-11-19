import { describe, expect, it } from "vitest";
import { decideAiKey, decideVoiceKey, isKeySource, noAiMessage } from "@/lib/ai-source";

const base = { hasInstanceKey: true };

describe("fuente de la IA", () => {
  it("negocios de siempre (NULL): su key si la hay, si no la de la instancia", () => {
    expect(decideAiKey({ ...base, source: null, orgKey: { providedBy: "operator" } }).use).toBe("org");
    expect(decideAiKey({ ...base, source: null, orgKey: null }).use).toBe("instance");
    expect(decideAiKey({ source: null, orgKey: null, hasInstanceKey: false })).toEqual({ use: "none", reason: "no_key" });
  });

  it("pendiente: nunca hay IA, ni siquiera con key de instancia o del negocio", () => {
    expect(decideAiKey({ ...base, source: "pendiente", orgKey: null })).toEqual({ use: "none", reason: "pending" });
    expect(decideAiKey({ ...base, source: "pendiente", orgKey: { providedBy: "operator" } }).use).toBe("none");
  });

  it("own: solo la llave del cliente; jamás cae a la del operador", () => {
    expect(decideAiKey({ ...base, source: "own", orgKey: { providedBy: "client" } }).use).toBe("org");
    expect(decideAiKey({ ...base, source: "own", orgKey: null })).toEqual({ use: "none", reason: "own_missing" });
    expect(decideAiKey({ ...base, source: "own", orgKey: { providedBy: "operator" } }).use).toBe("none");
  });

  it("crm: la llave que cargó el operador o la de la instancia; ignora una llave del cliente", () => {
    expect(decideAiKey({ ...base, source: "operator", orgKey: { providedBy: "operator" } }).use).toBe("org");
    expect(decideAiKey({ ...base, source: "operator", orgKey: null }).use).toBe("instance");
    expect(decideAiKey({ ...base, source: "operator", orgKey: { providedBy: "client" } }).use).toBe("instance");
    expect(decideAiKey({ source: "operator", orgKey: null, hasInstanceKey: false }).use).toBe("none");
  });

});

describe("fuente de la voz", () => {
  const v = { aiKeyOpenai: null, ownAudioKey: false, hasInstanceKey: true };

  it("NULL conserva el orden de siempre: key de IA OpenAI, key de audio, instancia", () => {
    expect(decideVoiceKey({ ...v, source: null, aiKeyOpenai: { providedBy: "operator" } }).use).toBe("ai_key");
    expect(decideVoiceKey({ ...v, source: null, ownAudioKey: true }).use).toBe("own_audio");
    expect(decideVoiceKey({ ...v, source: null }).use).toBe("instance");
    expect(decideVoiceKey({ ...v, source: null, hasInstanceKey: false }).use).toBe("none");
  });

  it("pendiente: sin voz", () => {
    expect(decideVoiceKey({ ...v, source: "pendiente", ownAudioKey: true }).use).toBe("none");
  });

  it("own: la key de IA OpenAI del cliente o su key de audio; nunca la de la instancia", () => {
    expect(decideVoiceKey({ ...v, source: "own", aiKeyOpenai: { providedBy: "client" } }).use).toBe("ai_key");
    expect(decideVoiceKey({ ...v, source: "own", ownAudioKey: true }).use).toBe("own_audio");
    expect(decideVoiceKey({ ...v, source: "own" })).toEqual({ use: "none", reason: "own_missing" });
    expect(decideVoiceKey({ ...v, source: "own", aiKeyOpenai: { providedBy: "operator" } }).use).toBe("none");
  });

  it("crm: la del operador o la de la instancia (se cobra aparte, sin consumo gratis)", () => {
    expect(decideVoiceKey({ ...v, source: "operator" }).use).toBe("instance");
    expect(decideVoiceKey({ ...v, source: "operator", aiKeyOpenai: { providedBy: "operator" } }).use).toBe("ai_key");
    expect(decideVoiceKey({ ...v, source: "operator", ownAudioKey: true }).use).toBe("instance");
  });
});

describe("mensajes", () => {
  it("los mensajes cubren cada motivo", () => {
    for (const r of ["pending", "own_missing", "no_key"] as const) expect(noAiMessage(r)).toBeTruthy();
    expect(noAiMessage(undefined)).toBeNull();
    expect(isKeySource("own")).toBe(true);
    expect(isKeySource("x")).toBe(false);
  });
});
