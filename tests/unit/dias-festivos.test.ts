import { describe, expect, it } from "vitest";
import { easterSunday, holidaysBetween, holidaysMx } from "@/lib/holidays";
import { noSlotsNote } from "@/lib/closed-day";

/** Días festivos de México y cómo se lo explica el agente al cliente cuando el día pedido está cerrado. */

const byName = (year: number, name: string) => holidaysMx(year).find((h) => h.name === name)?.date;

describe("festivos oficiales de México", () => {
  it("2026: las fechas de la Ley Federal del Trabajo", () => {
    expect(byName(2026, "Año Nuevo")).toBe("2026-01-01");
    expect(byName(2026, "Día de la Constitución")).toBe("2026-02-02"); // primer lunes de febrero
    expect(byName(2026, "Natalicio de Benito Juárez")).toBe("2026-03-16"); // tercer lunes de marzo
    expect(byName(2026, "Día del Trabajo")).toBe("2026-05-01");
    expect(byName(2026, "Día de la Independencia")).toBe("2026-09-16");
    expect(byName(2026, "Día de la Revolución")).toBe("2026-11-16"); // tercer lunes de noviembre
    expect(byName(2026, "Navidad")).toBe("2026-12-25");
  });

  it("2027: los lunes se recorren con el calendario", () => {
    expect(byName(2027, "Día de la Constitución")).toBe("2027-02-01");
    expect(byName(2027, "Natalicio de Benito Juárez")).toBe("2027-03-15");
    expect(byName(2027, "Día de la Revolución")).toBe("2027-11-15");
  });

  it("Semana Santa sale de la Pascua", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(byName(2026, "Jueves Santo")).toBe("2026-04-02");
    expect(byName(2026, "Viernes Santo")).toBe("2026-04-03");
    expect(byName(2027, "Viernes Santo")).toBe("2027-03-26");
  });

  it("la transmisión del Poder Ejecutivo solo cae cada 6 años (2024, 2030…)", () => {
    expect(byName(2024, "Transmisión del Poder Ejecutivo")).toBe("2024-12-01");
    expect(byName(2026, "Transmisión del Poder Ejecutivo")).toBeUndefined();
    expect(byName(2030, "Transmisión del Poder Ejecutivo")).toBe("2030-12-01");
  });

  it("oficiales y frecuentes quedan distinguidos, y todo viene ordenado por fecha", () => {
    const l = holidaysMx(2026);
    expect(l.filter((h) => h.official).map((h) => h.name)).toEqual([
      "Año Nuevo",
      "Día de la Constitución",
      "Natalicio de Benito Juárez",
      "Día del Trabajo",
      "Día de la Independencia",
      "Día de la Revolución",
      "Navidad",
    ]);
    expect(l.find((h) => h.name === "Nochebuena")?.official).toBe(false);
    expect([...l].map((h) => h.date)).toEqual([...l.map((h) => h.date)].sort());
  });

  it("holidaysBetween cruza el cambio de año", () => {
    const l = holidaysBetween("2026-12-20", "2027-01-05").map((h) => h.date);
    expect(l).toEqual(["2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01"]);
  });
});

describe("lo que dice el agente cuando el día está cerrado", () => {
  const hours = { mon: [{ start: "10:00", end: "19:00" }], fri: [{ start: "10:00", end: "19:00" }] };

  it("un festivo se explica como cierre (con su nombre), no como «ya está lleno»", () => {
    const t = noSlotsNote({ dayISO: "2026-12-25", hours, hasAlternatives: true, closure: { reason: "Navidad" } });
    expect(t).toContain("El viernes 25 de diciembre no tenemos atención (Navidad).");
    expect(t).not.toContain("ya no tenemos horarios");
    expect(t).toContain("Estos son los horarios más cercanos");
  });

  it("sin nombre de cierre, igual dice que no hay atención y agrega la explicación del negocio", () => {
    const t = noSlotsNote({
      dayISO: "2026-12-25",
      hours,
      hasAlternatives: false,
      closure: { reason: null },
      closedDaysNote: "Los días festivos descansamos.",
    });
    expect(t).toContain("no tenemos atención.");
    expect(t).toContain("Los días festivos descansamos.");
    expect(t).toContain("¿Te gustaría que revise otra fecha?");
  });

  it("un día abierto que simplemente se llenó sigue diciendo que ya no hay horarios", () => {
    const t = noSlotsNote({ dayISO: "2026-12-25", hours, hasAlternatives: true });
    expect(t).toContain("ya no tenemos horarios disponibles");
  });
});

import { expandDayRange, MAX_CLOSE_RANGE_DAYS } from "@/lib/holidays";

describe("cerrar un día o un periodo propio", () => {
  it("un solo día, o un periodo con ambos extremos", () => {
    expect(expandDayRange("2026-12-25")).toEqual(["2026-12-25"]);
    expect(expandDayRange("2026-12-25", "")).toEqual(["2026-12-25"]);
    expect(expandDayRange("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });
  it("fechas inválidas, al revés o demasiado largo → null", () => {
    expect(expandDayRange("25/12/2026")).toBeNull();
    expect(expandDayRange("2026-12-25", "2026-12-24")).toBeNull();
    expect(expandDayRange("2026-01-01", "2026-12-31")).toBeNull();
    expect(expandDayRange("2026-01-01", "2026-03-01", MAX_CLOSE_RANGE_DAYS)).toHaveLength(60);
    expect(expandDayRange("2026-01-01", "2026-03-02", MAX_CLOSE_RANGE_DAYS)).toBeNull();
  });
});
