import { describe, expect, it } from "vitest";
import { yearMismatchNote } from "@/lib/catalog-year";

const catalogo = ["Volkswagen Jetta 2019 Sedán", "Nissan Versa 2021 Sedán", "Toyota Hilux 2022 4x4"];

describe("yearMismatchNote", () => {
  it("avisa cuando piden un año que no hay y se ofrece otro del mismo nombre", () => {
    const nota = yearMismatchNote("¿Cuánto cuesta el Jetta 2020?", ["Volkswagen Jetta 2019 Sedán"], catalogo);
    expect(nota).toContain("2020");
    expect(nota).toContain("Volkswagen Jetta 2019 Sedán");
  });

  it("no avisa si el año pedido es el que se ofrece", () => {
    expect(yearMismatchNote("¿Cuánto cuesta el Jetta 2019?", ["Volkswagen Jetta 2019 Sedán"], catalogo)).toBeNull();
  });

  it("no avisa si el catálogo sí tiene el año pedido para ese nombre", () => {
    const todos = [...catalogo, "Volkswagen Jetta 2020 Sedán"];
    expect(yearMismatchNote("el Jetta 2020", ["Volkswagen Jetta 2019 Sedán"], todos)).toBeNull();
  });

  it("sin año en el mensaje no cambia nada", () => {
    expect(yearMismatchNote("Hola, busco un auto sedan", ["Nissan Versa 2021 Sedán"], catalogo)).toBeNull();
    expect(yearMismatchNote("tengo 50 mil", ["Toyota Hilux 2022 4x4"], catalogo)).toBeNull();
    expect(yearMismatchNote(undefined, ["Toyota Hilux 2022 4x4"], catalogo)).toBeNull();
    expect(yearMismatchNote("", ["Toyota Hilux 2022 4x4"], catalogo)).toBeNull();
  });

  it("el año de SU auto (a cuenta) no es el que busca", () => {
    expect(
      yearMismatchNote("mi Jetta 2015 lo dejo a cuenta, ¿qué tienen?", ["Volkswagen Jetta 2019 Sedán"], catalogo)
    ).toBeNull();
  });

  it("artículos sin año en el nombre no generan aviso", () => {
    expect(yearMismatchNote("quiero el plan básico 2020", ["Plan básico"], ["Plan básico"])).toBeNull();
  });
});
