import { describe, expect, it } from "vitest";
import { filterFreeSlots } from "@/server/agenda/availability";

const NOW = new Date("2026-10-09T17:00:00.000Z");
const at = (min: number) => ({
  startUtc: new Date(NOW.getTime() + min * 60_000).toISOString(),
  endUtc: new Date(NOW.getTime() + (min + 30) * 60_000).toISOString(),
});
const slots = [at(10), at(30), at(60), at(24 * 60), at(3 * 24 * 60)];
const starts = (r: { startUtc: string }[]) => r.map((x) => Math.round((Date.parse(x.startUtc) - NOW.getTime()) / 60_000));

describe("aviso mínimo en minutos", () => {
  const base = { now: NOW, timezone: "America/Tijuana", minNoticeHours: 0 };

  it("0 minutos: se ofrece hasta lo más próximo", () => {
    expect(starts(filterFreeSlots(slots, [], { ...base, minNoticeMinutes: 0 }))).toEqual([10, 30, 60, 1440, 4320]);
  });
  it("30 minutos: se descarta lo que empieza antes", () => {
    expect(starts(filterFreeSlots(slots, [], { ...base, minNoticeMinutes: 30 }))).toEqual([30, 60, 1440, 4320]);
  });
  it("1 día: solo de mañana en adelante", () => {
    expect(starts(filterFreeSlots(slots, [], { ...base, minNoticeMinutes: 1440 }))).toEqual([1440, 4320]);
  });
  it("2 días", () => {
    expect(starts(filterFreeSlots(slots, [], { ...base, minNoticeMinutes: 2880 }))).toEqual([4320]);
  });
  it("sin minutos usa las horas de siempre (filas viejas)", () => {
    expect(starts(filterFreeSlots(slots, [], { now: NOW, timezone: "America/Tijuana", minNoticeHours: 1 }))).toEqual([60, 1440, 4320]);
  });
});
