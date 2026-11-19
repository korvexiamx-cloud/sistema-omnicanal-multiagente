import { describe, expect, it } from "vitest";
import { PENDING_LOOKBACK_DAYS, isInProgress, isPendingResolution, type LiveCheck } from "@/lib/booking-now";

const START = Date.parse("2026-10-08T18:00:00.000Z");
const MIN = 60_000;
const DAY = 86_400_000;

const cita = (over: Partial<LiveCheck> = {}): LiveCheck => ({
  kind: "session",
  status: "agendada",
  scheduledAtUtc: new Date(START).toISOString(),
  durationMinutes: 60,
  ...over,
});

describe("cita por resolver (ya terminó y nadie la cerró)", () => {
  it("lo es desde que termina su horario (inclusive); antes, está en curso o por venir", () => {
    expect(isPendingResolution(cita(), START + 60 * MIN - 1)).toBe(false);
    expect(isPendingResolution(cita(), START + 60 * MIN)).toBe(true);
    expect(isPendingResolution(cita(), START + 3 * 60 * MIN)).toBe(true);
    expect(isPendingResolution(cita(), START - MIN)).toBe(false);
  });

  it("nunca es a la vez «en curso» y «por resolver»", () => {
    for (const t of [START - MIN, START, START + 30 * MIN, START + 60 * MIN, START + 90 * MIN]) {
      expect(isInProgress(cita(), t) && isPendingResolution(cita(), t)).toBe(false);
    }
  });

  it("solo las agendadas: realizadas, no-show, canceladas y bloqueos no avisan", () => {
    const despues = START + 2 * 60 * MIN;
    expect(isPendingResolution(cita({ status: "realizada" }), despues)).toBe(false);
    expect(isPendingResolution(cita({ status: "no_show" }), despues)).toBe(false);
    expect(isPendingResolution(cita({ status: "cancelada" }), despues)).toBe(false);
    expect(isPendingResolution(cita({ kind: "block" }), despues)).toBe(false);
  });

  it("las muy viejas ya no avisan (no parpadean para siempre)", () => {
    expect(isPendingResolution(cita(), START + 60 * MIN + (PENDING_LOOKBACK_DAYS - 1) * DAY)).toBe(true);
    expect(isPendingResolution(cita(), START + 60 * MIN + (PENDING_LOOKBACK_DAYS + 1) * DAY)).toBe(false);
  });

  it("una cita de grupo de 2 horas sigue en curso a la hora y media, no por resolver", () => {
    expect(isPendingResolution(cita({ durationMinutes: 120 }), START + 90 * MIN)).toBe(false);
    expect(isPendingResolution(cita({ durationMinutes: 120 }), START + 120 * MIN)).toBe(true);
  });

  it("fecha inválida: no avisa", () => {
    expect(isPendingResolution(cita({ scheduledAtUtc: "no-es-fecha" }), START)).toBe(false);
  });
});

describe("texto del LED de Citas", () => {
  it("dice cuántas están en curso y cuántas por resolver, con el singular y el plural bien", async () => {
    const { citasAlertText } = await import("@/lib/booking-now");
    expect(citasAlertText(1, 0)).toBe("1 cita en curso");
    expect(citasAlertText(2, 0)).toBe("2 citas en curso");
    expect(citasAlertText(0, 3)).toBe("3 por resolver");
    expect(citasAlertText(1, 2)).toBe("1 cita en curso · 2 por resolver");
    expect(citasAlertText(0, 0)).toBe("");
  });
});
