import { describe, expect, it } from "vitest";
import { isInProgress, liveFirst, type LiveCheck } from "@/lib/booking-now";

const START = Date.parse("2026-10-08T18:00:00.000Z");
const MIN = 60_000;

const cita = (over: Partial<LiveCheck> = {}): LiveCheck => ({
  kind: "session",
  status: "agendada",
  scheduledAtUtc: new Date(START).toISOString(),
  durationMinutes: 60,
  ...over,
});

describe("cita en curso", () => {
  it("lo es desde que empieza (inclusive) hasta que termina (exclusivo)", () => {
    expect(isInProgress(cita(), START - MIN)).toBe(false);
    expect(isInProgress(cita(), START)).toBe(true);
    expect(isInProgress(cita(), START + 30 * MIN)).toBe(true);
    expect(isInProgress(cita(), START + 60 * MIN - 1)).toBe(true);
    expect(isInProgress(cita(), START + 60 * MIN)).toBe(false);
  });

  it("una cita de 2 horas (grupo) sigue en curso a la hora y media", () => {
    expect(isInProgress(cita({ durationMinutes: 120 }), START + 90 * MIN)).toBe(true);
  });

  it("los bloqueos, canceladas, no-show y realizadas no parpadean", () => {
    const now = START + 10 * MIN;
    expect(isInProgress(cita({ kind: "block" }), now)).toBe(false);
    expect(isInProgress(cita({ status: "cancelada" }), now)).toBe(false);
    expect(isInProgress(cita({ status: "no_show" }), now)).toBe(false);
    expect(isInProgress(cita({ status: "realizada" }), now)).toBe(false);
  });

  it("sin hora conocida (0) o con una fecha inválida, ninguna está en curso", () => {
    expect(isInProgress(cita(), 0)).toBe(false);
    expect(isInProgress(cita({ scheduledAtUtc: "no-es-fecha" }), START)).toBe(false);
  });

  it("no hay tope: todas las que coincidan en ese momento están en curso", () => {
    const todas = Array.from({ length: 12 }, () => cita());
    expect(todas.filter((b) => isInProgress(b, START + MIN)).length).toBe(12);
  });

  it("liveFirst deja primero las que están en curso y conserva el orden del resto", () => {
    const antes = cita({ scheduledAtUtc: new Date(START - 5 * 60 * MIN).toISOString() });
    const ahora1 = cita();
    const despues = cita({ scheduledAtUtc: new Date(START + 5 * 60 * MIN).toISOString() });
    const ahora2 = cita({ durationMinutes: 90 });
    const out = liveFirst([antes, ahora1, despues, ahora2], START + 10 * MIN);
    expect(out).toEqual([ahora1, ahora2, antes, despues]);
  });
});
