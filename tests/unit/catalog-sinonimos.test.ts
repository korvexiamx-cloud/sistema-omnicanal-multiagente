import { describe, expect, it } from "vitest";
import { matchCatalogByWords } from "@/lib/catalog-match";
import { yearMismatchNote } from "@/lib/catalog-year";

const item = (id: string, name: string, category: string | null = null) => ({
  id,
  name,
  category,
  attributes: null,
  available: true,
});

const catalogo = [
  item("a", "Volkswagen Jetta 2019 Sedán", "Sedán"),
  item("b", "Toyota Hilux 2022 4x4", "Pickup"),
  item("c", "Chevrolet Silverado 2021", "Pickup"),
];

describe("matchCatalogByWords con sinónimos", () => {
  it("«camioneta» encuentra artículos que el catálogo llama «Pickup»", () => {
    const ids = matchCatalogByWords(catalogo, ["Busco una camioneta, tengo 50 mil"]).map((i) => i.id);
    expect(ids).toEqual(["b", "c"]);
  });

  it("«pickup» sigue encontrando lo mismo (sin cambio)", () => {
    const ids = matchCatalogByWords(catalogo, ["quiero una pickup"]).map((i) => i.id);
    expect(ids).toEqual(["b", "c"]);
  });

  it("sin palabras con contenido no devuelve nada", () => {
    expect(matchCatalogByWords(catalogo, ["hola gracias"])).toEqual([]);
  });

  it("una palabra sin sinónimo ni coincidencia no inventa resultados", () => {
    expect(matchCatalogByWords(catalogo, ["necesito una lancha"])).toEqual([]);
  });

  it("«departamento» encuentra un artículo que dice «depa» y viceversa", () => {
    const inm = [item("x", "Depa en renta Centro"), item("y", "Casa Norte")];
    expect(matchCatalogByWords(inm, ["busco departamento"]).map((i) => i.id)).toEqual(["x"]);
    expect(matchCatalogByWords(inm, ["busco vivienda"]).map((i) => i.id)).toEqual(["y"]);
  });
});

describe("yearMismatchNote sin artículo nombrado por el modelo", () => {
  const nombres = ["Volkswagen Jetta 2019 Sedán", "Nissan Versa 2021 Sedán", "Toyota Hilux 2022 4x4"];

  it("avisa aunque el modelo no haya nombrado ningún artículo", () => {
    const nota = yearMismatchNote("¿Cuánto cuesta el Jetta 2020?", [], nombres);
    expect(nota).toContain("2020");
    expect(nota).toContain("Volkswagen Jetta 2019 Sedán");
  });

  it("propone el año más cercano", () => {
    expect(yearMismatchNote("la Hilux 2023", [], nombres)).toContain("Toyota Hilux 2022 4x4");
  });

  it("no avisa si el año existe, si no hay año o si es de su auto", () => {
    expect(yearMismatchNote("¿Cuánto cuesta el Jetta 2019?", [], nombres)).toBeNull();
    expect(yearMismatchNote("busco un sedan", [], nombres)).toBeNull();
    expect(yearMismatchNote("mi Jetta 2015 va a cuenta", [], nombres)).toBeNull();
  });
});
