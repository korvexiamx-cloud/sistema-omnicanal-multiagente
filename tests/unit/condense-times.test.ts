import { describe, expect, it } from "vitest";
import { condenseTimes } from "@/server/agenda/spread";

const every = (stepMin: number, from = 9 * 60, to = 18 * 60) => {
  const out: string[] = [];
  for (let m = from; m < to; m += stepMin) out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return out;
};

describe("condenseTimes", () => {
  it("no toca un día con pocas horas", () => {
    const t = every(30, 10 * 60, 14 * 60);
    expect(condenseTimes(t)).toEqual({ shown: t, hidden: 0 });
  });

  it("agenda cada 15 min: deja :00 y :30 y avisa que hay más", () => {
    const t = every(15); // 36 horas
    const r = condenseTimes(t);
    expect(r.shown.every((x) => /:(00|30)$/.test(x))).toBe(true);
    expect(r.shown.length).toBeLessThanOrEqual(16);
    expect(r.hidden).toBe(t.length - r.shown.length);
    expect(r.hidden).toBeGreaterThan(0);
  });

  it("jornada larga cada 15 min: baja a horas en punto y respeta el tope", () => {
    const t = every(15, 6 * 60, 23 * 60);
    const r = condenseTimes(t, 12);
    expect(r.shown.length).toBeLessThanOrEqual(12);
    expect(r.shown[0]).toBe("06:00");
  });
});
