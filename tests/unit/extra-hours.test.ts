import { describe, expect, it } from "vitest";
import {
  dayIntervalsWithExtra,
  extraDaysOf,
  extraHoursInputSchema,
  extraWindowError,
  mergeIntervals,
} from "@/lib/extra-hours";
import { buildCandidateSlots } from "@/server/agenda/availability";
import { DEFAULT_CALENDAR_SETTINGS, type CalendarSettings } from "@/server/agenda/settings";

/** Horario extra por fecha: reglas puras y su efecto en los huecos candidatos. */

const settings = (over: Partial<CalendarSettings> = {}): CalendarSettings => ({ ...DEFAULT_CALENDAR_SETTINGS, ...over });

describe("extraWindowError", () => {
  it("acepta una franja de al menos 15 minutos", () => {
    expect(extraWindowError("10:00", "10:15")).toBeNull();
    expect(extraWindowError("08:00", "20:00")).toBeNull();
  });
  it("rechaza fin antes de inicio, franjas cortas y horas inválidas", () => {
    expect(extraWindowError("10:00", "09:00")).not.toBeNull();
    expect(extraWindowError("10:00", "10:10")).not.toBeNull();
    expect(extraWindowError("25:00", "26:00")).not.toBeNull();
  });
});

describe("extraDaysOf", () => {
  it("un solo día o un rango inclusivo", () => {
    expect(extraDaysOf("2026-08-08")).toEqual(["2026-08-08"]);
    expect(extraDaysOf("2026-08-30", "2026-09-02")).toEqual(["2026-08-30", "2026-08-31", "2026-09-01", "2026-09-02"]);
  });
  it("rango al revés o demasiado largo = vacío", () => {
    expect(extraDaysOf("2026-08-10", "2026-08-08")).toEqual([]);
    expect(extraDaysOf("2026-01-01", "2026-12-31")).toEqual([]);
  });
});

describe("mergeIntervals / dayIntervalsWithExtra", () => {
  it("une franjas que se encimen o se tocan", () => {
    expect(
      mergeIntervals([
        { start: "09:00", end: "10:00" },
        { start: "09:30", end: "11:00" },
        { start: "11:00", end: "12:00" },
        { start: "14:00", end: "15:00" },
      ])
    ).toEqual([
      { start: "09:00", end: "12:00" },
      { start: "14:00", end: "15:00" },
    ]);
  });
  it("solo suma las franjas de ese día", () => {
    const weekly = [{ start: "09:00", end: "13:00" }];
    const extras = [
      { day: "2026-08-08", start: "15:00", end: "18:00" },
      { day: "2026-08-09", start: "10:00", end: "11:00" },
    ];
    expect(dayIntervalsWithExtra(weekly, extras, "2026-08-08")).toEqual([
      { start: "09:00", end: "13:00" },
      { start: "15:00", end: "18:00" },
    ]);
    expect(dayIntervalsWithExtra(weekly, extras, "2026-08-10")).toEqual(weekly);
  });
});

describe("buildCandidateSlots con horario extra", () => {
  it("abre un día que normalmente está cerrado (sábado)", () => {
    // 2026-08-08 es sábado: cerrado en el horario por defecto.
    expect(buildCandidateSlots(settings(), "2026-08-08", "2026-08-08")).toHaveLength(0);
    const slots = buildCandidateSlots(settings({ slotMinutes: 60 }), "2026-08-08", "2026-08-08", {
      extraHours: [{ day: "2026-08-08", start: "10:00", end: "13:00" }],
    });
    expect(slots).toHaveLength(3);
  });

  it("agrega horas fuera del horario de un día abierto, sin duplicar las que ya existen", () => {
    // Miércoles 2026-08-05: 09:00–18:00 por defecto.
    const base = buildCandidateSlots(settings({ slotMinutes: 60 }), "2026-08-05", "2026-08-05");
    const more = buildCandidateSlots(settings({ slotMinutes: 60 }), "2026-08-05", "2026-08-05", {
      extraHours: [
        { day: "2026-08-05", start: "18:00", end: "20:00" },
        { day: "2026-08-05", start: "09:00", end: "12:00" }, // encima de lo ya abierto
      ],
    });
    expect(more).toHaveLength(base.length + 2);
    const starts = more.map((s) => s.startUtc);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it("el horario extra de otra fecha no cambia nada", () => {
    const base = buildCandidateSlots(settings(), "2026-08-05", "2026-08-05");
    const same = buildCandidateSlots(settings(), "2026-08-05", "2026-08-05", {
      extraHours: [{ day: "2026-08-06", start: "19:00", end: "21:00" }],
    });
    expect(same).toHaveLength(base.length);
  });
});

describe("extraHoursInputSchema", () => {
  it("valida formato de fecha y hora", () => {
    expect(extraHoursInputSchema.safeParse({ day: "2026-08-08", startTime: "10:00", endTime: "14:00" }).success).toBe(true);
    expect(extraHoursInputSchema.safeParse({ day: "08/08/2026", startTime: "10:00", endTime: "14:00" }).success).toBe(false);
    expect(extraHoursInputSchema.safeParse({ day: "2026-08-08", startTime: "10", endTime: "14:00" }).success).toBe(false);
  });
});
