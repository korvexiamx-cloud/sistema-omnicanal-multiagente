import { describe, expect, it } from "vitest";
import { needsPriceClarification, shouldListPrices } from "@/lib/price-clarify";

const base = { priceAsked: true, hasCard: false, hasFiles: false, replyText: "Con gusto te ayudo 😊 Los costos dependen del tratamiento.", customerText: "precio", hasCatalog: true };

describe("needsPriceClarification", () => {
  it("precio suelto y respuesta sin ficha ni pregunta: pregunta de qué", () => expect(needsPriceClarification(base)).toBe(true));
  it("si ya trae pregunta, no agrega otra", () => expect(needsPriceClarification({ ...base, replyText: "Los costos varían. ¿De cuál te cuento?" })).toBe(false));
  it("si ya sale la ficha o un archivo, no", () => {
    expect(needsPriceClarification({ ...base, hasCard: true })).toBe(false);
    expect(needsPriceClarification({ ...base, hasFiles: true })).toBe(false);
  });
  it("si no preguntó el precio o no hay catálogo, no", () => {
    expect(needsPriceClarification({ ...base, priceAsked: false })).toBe(false);
    expect(needsPriceClarification({ ...base, hasCatalog: false })).toBe(false);
  });
  it("en inglés no se mete: decide el modelo", () => expect(needsPriceClarification({ ...base, customerText: "How much is it?" })).toBe(false));
  it("mezcla en español sí", () => expect(needsPriceClarification({ ...base, customerText: "cuánto cuesta? price" })).toBe(true));
});

describe("shouldListPrices", () => {
  it("lista solo con 2 a 4 artículos disponibles", () => {
    expect([0, 1, 2, 3, 4, 5, 40].map(shouldListPrices)).toEqual([false, false, true, true, true, false, false]);
  });
});
