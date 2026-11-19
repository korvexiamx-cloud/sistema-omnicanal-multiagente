import { describe, expect, it } from "vitest";
import { detectPartySize } from "@/lib/party-size";

describe("cuántas personas van a la cita (por código)", () => {
  it.each([
    ["hola, quiero un servicio A para mi hijo y para mí", 2],
    ["quiero cita para mi esposa y yo", 2],
    ["somos 3", 3],
    ["vamos dos", 2],
    ["cita para 2 personas", 2],
    ["para mis dos hijos y yo", 3],
    ["yo y mi hijo", 2],
    ["para mi hija y para mí", 2],
  ])("%s → %i", (text, n) => {
    expect(detectPartySize([text])).toBe(n);
  });

  it.each([
    "quiero una cita para mi hijo",
    "para las 2 pm",
    "a las 2 de la tarde",
    "para el 3 de octubre",
    "tengo 2 hijos",
    "servicio A",
    "",
  ])("%s → una sola persona", (text) => {
    expect(detectPartySize([text])).toBe(1);
  });

  it("toma el grupo más reciente que se reconozca", () => {
    expect(detectPartySize(["10 está bien", "es para mi hijo y para mí", "hola"])).toBe(2);
  });

  it("sin mensajes, una persona", () => {
    expect(detectPartySize([])).toBe(1);
    expect(detectPartySize([null, undefined])).toBe(1);
  });
});
