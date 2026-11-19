import { describe, expect, it } from "vitest";
import { parseRequestedDay } from "@/server/agenda/requested-day";

// Martes 29 de septiembre de 2026.
const TODAY = "2026-09-29";

describe("parseRequestedDay", () => {
  it.each([
    ["mañana, ¿qué horarios hay para servicio D?", "2026-09-30"],
    ["Entonces mejor mañana", "2026-09-30"],
    ["pasado mañana", "2026-10-01"],
    ["hoy en la tarde", "2026-09-29"],
    ["quiero el viernes 27 de noviembre", "2026-11-27"],
    ["el 3 de octubre", "2026-10-03"],
    ["el 5 de enero", "2027-01-05"],
    ["el viernes", "2026-10-02"],
    ["el martes", "2026-10-06"],
    ["dentro de 2 meses", "2026-11-29"],
    ["en tres semanas", "2026-10-20"],
    ["dentro de 10 días", "2026-10-09"],
    ["la próxima semana", "2026-10-05"],
  ])("%s → %s", (text, expected) => {
    expect(parseRequestedDay(text, TODAY)).toBe(expected);
  });

  it("no confunde 'por la mañana' con mañana", () => {
    expect(parseRequestedDay("prefiero por la mañana", TODAY)).toBeNull();
    expect(parseRequestedDay("en la mañana si se puede", TODAY)).toBeNull();
  });

  it("devuelve null sin fecha reconocible", () => {
    expect(parseRequestedDay("sí, dime los horarios", TODAY)).toBeNull();
    expect(parseRequestedDay("ese día", TODAY)).toBeNull();
  });

  it("rechaza fechas imposibles", () => {
    expect(parseRequestedDay("el 31 de noviembre", TODAY)).toBeNull();
  });
});
