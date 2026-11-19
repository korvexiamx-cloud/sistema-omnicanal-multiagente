import { describe, expect, it } from "vitest";
import { overBudgetNote } from "@/lib/budget";
import { extractFichaFromText } from "@/lib/ficha-extract";
import { renderPostServiceMessage } from "@/lib/post-service";

describe("aviso de presupuesto con la moneda del negocio", () => {
  it("catálogo en dólares: el aviso sale en dólares", () => {
    const note = overBudgetNote(1_000, [{ name: "Paquete Alfa", priceCents: 250_000, currency: "USD" }])!;
    expect(note).toContain("Paquete Alfa");
    expect(note).toMatch(/USD|US\$/);
    expect(note).not.toMatch(/MXN/);
  });

  it("catálogo en pesos (o sin moneda): igual que antes", () => {
    const note = overBudgetNote(50_000, [{ name: "Producto Alfa 100", priceCents: 23_900_000, currency: "MXN" }])!;
    expect(note).toContain("$239,000");
    expect(overBudgetNote(50_000, [{ name: "Alfa", priceCents: 23_900_000 }])).toContain("$239,000");
  });

  it("una moneda rara no revienta", () => {
    expect(() => overBudgetNote(10, [{ name: "X", priceCents: 100_000, currency: "NOPE" }])).not.toThrow();
  });
});

describe("nombre en minúsculas cuando es una presentación", () => {
  it.each([
    ["soy juan", "Juan"],
    ["hola soy juan", "Juan"],
    ["Hola, soy maría López", "María López"],
    ["buenas tardes soy carlos y quiero una cita", "Carlos"],
    ["me llamo ana", "Ana"],
  ])("%s", (text, nombre) => {
    expect(extractFichaFromText(text).nombre).toBe(nombre);
  });

  it.each([
    "soy alérgico a la penicilina",
    "soy repartidor",
    "soy de Ciudad A",
    "soy el dueño del local",
    "no sé si soy candidato para el tratamiento de servicio B que me recomendaron",
    "mi hijo soy yo",
  ])("%s NO es un nombre", (text) => {
    expect(extractFichaFromText(text).nombre).toBeUndefined();
  });
});

describe("mensaje de post-venta (negocios sin citas)", () => {
  it("usa lo que compró o «tu compra» si no se sabe", () => {
    expect(renderPostServiceMessage(null, { nombre: "Ana", servicio: "Ramo de rosas" })).toContain("Ramo de rosas");
    expect(renderPostServiceMessage(null, { nombre: "Ana", servicio: "tu compra" })).toContain("tu compra");
  });
});
