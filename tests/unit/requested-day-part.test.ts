import { describe, expect, it } from "vitest";
import { filterByDayPart, firstDayPart, parseDayPart } from "@/server/agenda/requested-time";

describe("parseDayPart", () => {
  it.each([
    ["Mañana a primera hora", "morning"],
    ["por la mañana por favor", "morning"],
    ["en la mañana", "morning"],
    ["lo más temprano que tengan", "morning"],
    ["En la tarde me queda mejor", "afternoon"],
    ["por la noche", "afternoon"],
    ["saliendo del trabajo", "afternoon"],
  ])("«%s» → %s", (text, part) => {
    expect(parseDayPart(text)).toBe(part);
  });

  it("«mañana» como el día siguiente NO es la parte del día", () => {
    expect(parseDayPart("quiero cita mañana")).toBeNull();
    expect(parseDayPart("¿puede ser mañana jueves?")).toBeNull();
    expect(parseDayPart("Hola")).toBeNull();
  });

  it("firstDayPart toma el más reciente que se reconozca", () => {
    expect(firstDayPart(["ok", "mejor en la tarde", "por la mañana"])).toBe("afternoon");
    expect(firstDayPart(["ok", "gracias"])).toBeNull();
    expect(firstDayPart(undefined)).toBeNull();
  });
});

describe("filterByDayPart (zona America/Mexico_City, UTC-6 sin horario de verano)", () => {
  // 10:00, 11:30, 13:00 y 16:00 hora local
  const slots = [
    { startUtc: "2026-10-08T16:00:00.000Z" },
    { startUtc: "2026-10-08T17:30:00.000Z" },
    { startUtc: "2026-10-08T19:00:00.000Z" },
    { startUtc: "2026-10-08T22:00:00.000Z" },
  ];
  const tz = "America/Mexico_City";

  it("mañana: solo antes de las 12:00", () => {
    expect(filterByDayPart(slots, "morning", tz).map((s) => s.startUtc)).toEqual([
      "2026-10-08T16:00:00.000Z",
      "2026-10-08T17:30:00.000Z",
    ]);
  });

  it("tarde: desde las 12:00", () => {
    expect(filterByDayPart(slots, "afternoon", tz)).toHaveLength(2);
  });

  it("sin parte del día, o si el filtro vaciaría la lista, devuelve todos", () => {
    expect(filterByDayPart(slots, null, tz)).toHaveLength(4);
    expect(filterByDayPart([slots[3]!], "morning", tz)).toHaveLength(1);
  });
});
