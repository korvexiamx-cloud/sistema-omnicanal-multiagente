import { describe, expect, it } from "vitest";
import { isBareGreeting } from "@/lib/bare-greeting";
import { stripInternalIds } from "@/lib/internal-ids";

describe("stripInternalIds", () => {
  it("quita la etiqueta [id:…] copiada por el modelo", () => {
    expect(stripInternalIds("1. Nissan Versa 2021 Sedán por $239,000.00 [id:cat_fomgzpu41nwinzka9y0f]")).toBe(
      "1. Nissan Versa 2021 Sedán por $239,000.00"
    );
  });

  it("quita varias etiquetas y no deja espacios al final de línea", () => {
    expect(stripInternalIds("Opción A [id:cat_a]\nOpción B [id:cat_b]\nFin")).toBe("Opción A\nOpción B\nFin");
  });

  it("sin etiquetas devuelve el mismo texto", () => {
    const t = "Hola, ¿te gustaría probar el auto? Precio: $239,000 [nota]";
    expect(stripInternalIds(t)).toBe(t);
    expect(stripInternalIds("")).toBe("");
  });

  it("no toca corchetes que no son ids", () => {
    expect(stripInternalIds("Horario [lun-vie] 9 a 18")).toBe("Horario [lun-vie] 9 a 18");
  });
});

describe("isBareGreeting", () => {
  it("detecta respuestas que son solo un saludo", () => {
    for (const t of ["¡Hola!", "¡Hola! 😊", "Hola", "Buenas tardes", "¡Buenos días!", "¿Qué tal?", "Hello!"]) {
      expect(isBareGreeting(t)).toBe(true);
    }
  });

  it("no marca respuestas con contenido", () => {
    expect(isBareGreeting("¡Hola! ¿Te gustaría probar alguno de estos?")).toBe(false);
    expect(isBareGreeting("Tengo algunas camionetas para ti")).toBe(false);
    expect(isBareGreeting("Hola, tengo la Hilux disponible")).toBe(false);
  });

  it("vacío o nulo no es saludo", () => {
    expect(isBareGreeting("")).toBe(false);
    expect(isBareGreeting("   ")).toBe(false);
    expect(isBareGreeting(null)).toBe(false);
    expect(isBareGreeting(undefined)).toBe(false);
  });

  it("un texto largo no es un saludo aunque empiece con uno", () => {
    expect(isBareGreeting("Hola " + "x".repeat(60))).toBe(false);
  });
});
