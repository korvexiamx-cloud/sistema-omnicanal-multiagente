import { describe, expect, it } from "vitest";
import { filterFreeSlots } from "@/server/agenda/availability";

const slot = (h: number) => ({
  startUtc: `2026-11-20T${String(h).padStart(2, "0")}:00:00.000Z`,
  endUtc: `2026-11-20T${String(h + 1).padStart(2, "0")}:00:00.000Z`,
});

describe("respiro (buffer) en los dos lados de una cita", () => {
  const opts = { now: new Date("2026-11-19T00:00:00Z"), minNoticeHours: 0, timezone: "UTC", bufferMinutes: 30 };

  it("sin respiro, los huecos pegados a la cita quedan libres", () => {
    const free = filterFreeSlots([slot(9), slot(10), slot(11)], [slot(10)], { ...opts, bufferMinutes: 0 });
    expect(free.map((s) => s.startUtc.slice(11, 13))).toEqual(["09", "11"]);
  });

  it("con respiro de 30 min, ni el hueco de antes ni el de después pegados a la cita se ofrecen", () => {
    const free = filterFreeSlots([slot(8), slot(9), slot(10), slot(11), slot(12)], [slot(10)], opts);
    expect(free.map((s) => s.startUtc.slice(11, 13))).toEqual(["08", "12"]);
  });
});
