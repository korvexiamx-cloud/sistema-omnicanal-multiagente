import { describe, expect, it } from "vitest";
import { expandWorkingDayToUtc } from "@/lib/time/slots";
import {
  buildCandidateSlots,
  filterFreeSlots,
  mergeProSlots,
  type ProSlot,
} from "@/server/agenda/availability";
import { matchByName, professionalsForService, norm } from "@/server/agenda/resources";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";

const TZ = "America/Mexico_City";

describe("duración por servicio", () => {
  it("una cita larga solo se ofrece si CABE antes de cerrar", () => {
    // 09:00-11:00, rejilla de 30 min, servicio de 60 min: el último inicio es 10:00.
    const slots = expandWorkingDayToUtc("2026-09-21", [{ start: "09:00", end: "11:00" }], TZ, 30, 0, 60);
    expect(slots).toHaveLength(3);
    const dur = (s: { startUtc: string; endUtc: string }) => (Date.parse(s.endUtc) - Date.parse(s.startUtc)) / 60000;
    expect(slots.every((s) => dur(s) === 60)).toBe(true);
  });

  it("sin servicio, la duración es la de siempre", () => {
    const slots = expandWorkingDayToUtc("2026-09-21", [{ start: "09:00", end: "11:00" }], TZ, 30, 0);
    expect(slots).toHaveLength(4);
  });

  it("120 min no se ofrece a las 17:30 si el negocio cierra a las 18:00", () => {
    const slots = expandWorkingDayToUtc("2026-09-21", [{ start: "09:00", end: "18:00" }], TZ, 30, 0, 120);
    const last = slots[slots.length - 1]!;
    expect(new Date(last.endUtc).getUTCHours()).toBeLessThanOrEqual(24); // sanity
    // el último inicio deja 2 h completas: 16:00 (hora local) → 22:00 UTC
    expect(slots.length).toBe(15); // 09:00..16:00 cada 30 min
  });
});

describe("horario propio de un profesional", () => {
  it("usa SU horario, no el general", () => {
    const from = "2026-09-21"; // lunes
    const general = buildCandidateSlots(DEFAULT_CALENDAR_SETTINGS, from, from);
    const propio = buildCandidateSlots(DEFAULT_CALENDAR_SETTINGS, from, from, {
      weeklyHours: { mon: [{ start: "14:00", end: "16:00" }] },
    });
    expect(propio.length).toBe(4);
    expect(propio.length).toBeLessThan(general.length);
  });
});

describe("respiro entre citas", () => {
  it("se cuenta después de una cita ocupada de cualquier duración", () => {
    const candidates = [
      { startUtc: "2026-09-21T16:30:00.000Z", endUtc: "2026-09-21T17:00:00.000Z" },
      { startUtc: "2026-09-21T17:00:00.000Z", endUtc: "2026-09-21T17:30:00.000Z" },
    ];
    const busy = [{ startUtc: "2026-09-21T15:30:00.000Z", endUtc: "2026-09-21T16:30:00.000Z" }];
    const free = filterFreeSlots(candidates, busy, {
      now: new Date("2026-09-20T00:00:00Z"),
      minNoticeHours: 0,
      timezone: TZ,
      bufferMinutes: 15,
    });
    expect(free.map((s) => s.startUtc)).toEqual(["2026-09-21T17:00:00.000Z"]);
  });
});

describe("varios profesionales", () => {
  const mk = (start: string, pro: string | null): ProSlot => ({
    startUtc: start,
    endUtc: start,
    label: start,
    professionalId: pro,
  });

  it("un horario que varios pueden atender se ofrece UNA vez", () => {
    const merged = mergeProSlots([mk("2026-09-21T16:00:00.000Z", "a"), mk("2026-09-21T16:00:00.000Z", "b"), mk("2026-09-21T16:30:00.000Z", "b")]);
    expect(merged.map((s) => s.startUtc)).toEqual(["2026-09-21T16:00:00.000Z", "2026-09-21T16:30:00.000Z"]);
  });

  it("un servicio restringido solo lo hacen sus profesionales", () => {
    const pros = [
      { id: "a", name: "Ana", userId: null, locationId: null, weeklyHours: null, specialty: null, bio: null, photoUrl: null, telegramId: null, messengerId: null, instagramId: null, phone: null, staffPrompt: null, active: true },
      { id: "b", name: "Beto", userId: null, locationId: null, weeklyHours: null, specialty: null, bio: null, photoUrl: null, telegramId: null, messengerId: null, instagramId: null, phone: null, staffPrompt: null, active: true },
    ];
    const svc = { id: "s", name: "Tinte", durationMinutes: 120, professionalIds: ["b"], active: true, extraMinutesPerPerson: 0, pricePerPerson: false };
    expect(professionalsForService(pros, svc).map((p) => p.id)).toEqual(["b"]);
    expect(professionalsForService(pros, { ...svc, professionalIds: [] }).map((p) => p.id)).toEqual(["a", "b"]);
    expect(professionalsForService(pros, null).map((p) => p.id)).toEqual(["a", "b"]);
  });
});

describe("nombres que escribe el modelo", () => {
  it("compara sin acentos ni mayúsculas", () => {
    expect(norm("  Servícío D ")).toBe("servicio d");
    const svcs = [{ name: "Servicio A" }, { name: "Corte" }];
    expect(matchByName(svcs, "SERVICIO a")?.name).toBe("Servicio A");
    expect(matchByName(svcs, "extracción")).toBeNull();
    expect(matchByName(svcs, undefined)).toBeNull();
  });
});
