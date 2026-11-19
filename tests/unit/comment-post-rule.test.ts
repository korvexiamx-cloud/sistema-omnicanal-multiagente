import { describe, expect, it } from "vitest";
import { matchesKeywords } from "@/server/comments/auto-dm-text";
import { isEmptyRule, normalizeRule, resolvePostBehavior, type PostRule } from "@/lib/comment-post-rule";

const general = {
  publicReplyMode: "ia" as const,
  publicReplyText: "Texto general",
  aiReplyPrompt: "Sé breve",
  autoDmEnabled: false,
  autoDmMode: "fijo" as const,
  autoDmText: "DM general",
};
const none: PostRule = { publicReplyMode: null, publicReplyText: null, aiReplyPrompt: null, autoDmMode: null, autoDmText: null, keywords: null };

describe("regla de respuesta por publicación", () => {
  it("sin regla o con la regla vacía todo queda como lo general", () => {
    for (const rule of [null, none]) {
      const b = resolvePostBehavior(general, rule);
      expect(b).toMatchObject({ publicMode: "ia", aiPrompt: "Sé breve", dmEnabled: false, dmMode: "fijo", hasRule: false });
    }
  });
  it("texto fijo propio gana sobre lo general, solo en esa publicación", () => {
    const b = resolvePostBehavior(general, { ...none, publicReplyMode: "fijo", publicReplyText: " Sorteo: ¡suerte, {nombre}! " });
    expect(b.publicMode).toBe("fijo");
    expect(b.publicText).toBe("Sorteo: ¡suerte, {nombre}!");
    expect(b.hasRule).toBe(true);
  });
  it("la regla puede apagar la respuesta pública aunque lo general esté encendido", () => {
    expect(resolvePostBehavior(general, { ...none, publicReplyMode: "off" }).publicMode).toBe("off");
  });
  it("instrucciones propias para la IA reemplazan a las generales", () => {
    expect(resolvePostBehavior(general, { ...none, aiReplyPrompt: "Es un sorteo" }).aiPrompt).toBe("Es un sorteo");
  });
  it("el mensaje privado propio funciona aunque el general esté apagado; «off» lo apaga aunque el general esté encendido", () => {
    const on = resolvePostBehavior(general, { ...none, autoDmMode: "fijo", autoDmText: "Hola {nombre}" });
    expect(on).toMatchObject({ dmEnabled: true, dmMode: "fijo", dmText: "Hola {nombre}" });
    const off = resolvePostBehavior({ ...general, autoDmEnabled: true }, { ...none, autoDmMode: "off" });
    expect(off.dmEnabled).toBe(false);
    expect(resolvePostBehavior(general, { ...none, autoDmMode: "ia" })).toMatchObject({ dmEnabled: true, dmMode: "ia" });
  });
  it("las palabras clave son de la publicación y cuentan solo con regla", () => {
    expect(resolvePostBehavior(general, { ...none, keywords: " hola, info " }).postKeywords).toBe("hola, info");
    expect(resolvePostBehavior(general, { ...none, publicReplyMode: "fijo" }).postKeywords).toBeNull();
    expect(resolvePostBehavior(general, null).postKeywords).toBeNull();
    expect(resolvePostBehavior(general, { ...none, keywords: "hola" }).hasRule).toBe(true);
  });
  it("«hola», «saludos» e «info» disparan; otra cosa no (sin acentos ni mayúsculas)", () => {
    const kw = "hola, saludos, INFO";
    for (const t of ["Hola!", "Saludos desde Tijuana", "quiero Información", "info porfa"]) {
      expect(matchesKeywords(t, kw)).toBe(true);
    }
    expect(matchesKeywords("qué bonito", kw)).toBe(false);
    expect(matchesKeywords("cualquier cosa", null)).toBe(true);
  });
  it("normalizeRule recorta, vacía = null, y una regla toda vacía se detecta", () => {
    const r = normalizeRule({ publicReplyText: "   ", aiReplyPrompt: "  x  " });
    expect(r.publicReplyText).toBeNull();
    expect(r.aiReplyPrompt).toBe("x");
    expect(isEmptyRule(normalizeRule({ publicReplyText: " " }))).toBe(true);
    expect(isEmptyRule(r)).toBe(false);
  });
});
