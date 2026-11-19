import { describe, expect, it } from "vitest";
import { expandWorkingDayToUtc } from "@/lib/time/slots";
import { localHHMM } from "@/server/agenda/requested-time";

/**
 * El agente es dinámico con la duración: un horario solo se ofrece si TODA la
 * cita cabe dentro de un tramo de trabajo. La comida parte el día en dos
 * tramos, así que un servicio de 2 horas no puede empezar a las 12:00 si se
 * sale a comer a la 1 (chocaría); se ofrece 11:00 o después de comer.
 */
const TZ = "America/Mexico_City";
const DAY = "2026-10-08";
// 10:00–13:00 y 14:00–18:00 (comida de 13:00 a 14:00)
const INTERVALS = [
  { start: "10:00", end: "13:00" },
  { start: "14:00", end: "18:00" },
];
const starts = (duration?: number) =>
  expandWorkingDayToUtc(DAY, INTERVALS, TZ, 30, 0, duration).map((s) => localHHMM(s.startUtc, TZ));

describe("duración del servicio vs. comida", () => {
  it("servicio de 2 h: a las 12:00 chocaría con la comida, a las 11:00 cabe justo", () => {
    const s = starts(120);
    expect(s).not.toContain("12:00");
    expect(s).not.toContain("11:30");
    expect(s).toContain("11:00");
    expect(s).toContain("14:00");
    expect(s).toContain("16:00");
    expect(s).not.toContain("16:30"); // terminaría a las 18:30, ya cerrado
  });

  it("servicio de 30 min: sí se ofrece justo antes de comer", () => {
    expect(starts(30)).toContain("12:30");
  });

  it("servicio de 1 h: último horario antes de comer es 12:00", () => {
    const s = starts(60);
    expect(s).toContain("12:00");
    expect(s).not.toContain("12:30");
  });
});
