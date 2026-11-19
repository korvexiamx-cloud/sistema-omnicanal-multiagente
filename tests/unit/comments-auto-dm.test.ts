import { describe, expect, it } from "vitest";
import { firstNameFor, matchesKeywords, parseKeywords, renderAutoDm } from "@/server/comments/auto-dm-text";
import { DEFAULT_AUTO_DM_TEXT } from "@/lib/comments";

describe("matchesKeywords", () => {
  it("sin palabras clave, todo comentario dispara el mensaje", () => {
    expect(matchesKeywords("hola", null)).toBe(true);
    expect(matchesKeywords("hola", "")).toBe(true);
    expect(matchesKeywords("hola", " , ,\n")).toBe(true);
  });

  it("dispara si contiene alguna palabra, sin importar mayúsculas ni acentos", () => {
    expect(matchesKeywords("¿Me pasan el PRECIO?", "precio, info")).toBe(true);
    expect(matchesKeywords("Quiero una cotización", "cotizacion")).toBe(true);
    expect(matchesKeywords("Quiero una cotizacion", "Cotización")).toBe(true);
  });

  it("no dispara si no contiene ninguna", () => {
    expect(matchesKeywords("qué bonita foto", "precio, info")).toBe(false);
  });

  it("acepta coma o salto de línea", () => {
    expect(parseKeywords("a, b\nc")).toEqual(["a", "b", "c"]);
  });
});

describe("firstNameFor", () => {
  it("en Facebook usa el nombre de pila", () => {
    expect(firstNameFor("facebook", "maría López")).toBe("María");
  });
  it("en Instagram solo si el usuario parece un nombre", () => {
    expect(firstNameFor("instagram", "laura")).toBe("Laura");
    expect(firstNameFor("instagram", "laardillamaestra_22")).toBeNull();
    expect(firstNameFor("instagram", "mario.mendoza")).toBeNull();
  });
  it("sin nombre devuelve null", () => {
    expect(firstNameFor("facebook", null)).toBeNull();
    expect(firstNameFor("facebook", "  ")).toBeNull();
  });
});

describe("renderAutoDm", () => {
  it("reemplaza {nombre}", () => {
    expect(renderAutoDm("¡Hola {nombre}! Gracias.", "María")).toBe("¡Hola María! Gracias.");
  });
  it("sin nombre desaparece sin dejar espacios ni comas sueltas", () => {
    expect(renderAutoDm("¡Hola {nombre}! Gracias.", null)).toBe("¡Hola! Gracias.");
    expect(renderAutoDm("Hola {nombre}, gracias", null)).toBe("Hola, gracias");
  });
  it("el texto por defecto se arma bien con y sin nombre", () => {
    expect(renderAutoDm(DEFAULT_AUTO_DM_TEXT, "Ana")).toContain("¡Hola Ana!");
    expect(renderAutoDm(DEFAULT_AUTO_DM_TEXT, null)).toContain("¡Hola!");
    expect(renderAutoDm(DEFAULT_AUTO_DM_TEXT, null)).not.toContain("{");
  });
});
