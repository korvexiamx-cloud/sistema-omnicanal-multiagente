import { describe, expect, it } from "vitest";
import { buildCandidateSlots, filterFreeSlots, settingsForPro } from "@/server/agenda/availability";
import { DEFAULT_CALENDAR_SETTINGS, type CalendarSettings } from "@/server/agenda/settings";

const business: CalendarSettings = {
  ...DEFAULT_CALENDAR_SETTINGS,
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 2,
  minNoticeMinutes: 120,
  maxDaysAhead: 30,
};

describe("settingsForPro", () => {
  it("sin reglas propias hereda las del negocio", () => {
    const s = settingsForPro(business, { bufferMinutes: null, minNoticeMinutes: null, maxDaysAhead: null });
    expect(s.bufferMinutes).toBe(0);
    expect(s.minNoticeMinutes).toBe(120);
    expect(s.maxDaysAhead).toBe(30);
  });

  it("sin persona devuelve el negocio tal cual", () => {
    expect(settingsForPro(business, null)).toBe(business);
  });

  it("cada regla propia gana solo en su campo", () => {
    const s = settingsForPro(business, { bufferMinutes: 10, minNoticeMinutes: null, maxDaysAhead: 7 });
    expect(s.bufferMinutes).toBe(10);
    expect(s.minNoticeMinutes).toBe(120);
    expect(s.maxDaysAhead).toBe(7);
  });

  it("un aviso propio de 0 es válido (no cae al del negocio) y deriva las horas", () => {
    const s = settingsForPro(business, { minNoticeMinutes: 0 });
    expect(s.minNoticeMinutes).toBe(0);
    expect(s.minNoticeHours).toBe(0);
    expect(settingsForPro(business, { minNoticeMinutes: 90 }).minNoticeHours).toBe(2);
  });

  it("dos personas con reglas distintas ven horarios distintos del mismo día", () => {
    const now = new Date("2026-10-09T17:00:00.000Z"); // 10:00 en Ciudad A
    const day = "2026-10-09";
    const hours = { fri: [{ start: "09:00", end: "18:00" }] };
    const offered = (s: CalendarSettings) =>
      filterFreeSlots(buildCandidateSlots(s, day, day, { weeklyHours: hours }), [], {
        now,
        minNoticeHours: s.minNoticeHours,
        minNoticeMinutes: s.minNoticeMinutes,
        timezone: s.timezone,
      }).map((x) => x.label);
    const sinAviso = offered(settingsForPro({ ...business, timezone: "America/Tijuana" }, { minNoticeMinutes: 0 }));
    const conAviso = offered(settingsForPro({ ...business, timezone: "America/Tijuana" }, { minNoticeMinutes: 240 }));
    expect(sinAviso.length).toBeGreaterThan(conAviso.length);
  });

  it("el descanso propio cambia el paso entre horarios", () => {
    const slots = (b: number) =>
      buildCandidateSlots(settingsForPro(business, { bufferMinutes: b }), "2026-10-09", "2026-10-09", {
        weeklyHours: { fri: [{ start: "09:00", end: "12:00" }] },
      }).length;
    expect(slots(0)).toBeGreaterThan(slots(30));
  });
});
