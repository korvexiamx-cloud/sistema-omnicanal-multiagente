import { describe, expect, it } from "vitest";
import { clockLabel, createThrottle, mostLikely, outOfRangeReason } from "@/lib/out-of-range";
import { timeTargets } from "@/server/agenda/choose-slot";
import { NOTIFY_EVENTS, parseNotifyConfig } from "@/lib/notify-config";

const OFFICE = [{ start: "09:00", end: "18:00" }];

describe("outOfRangeReason", () => {
  it("un día sin franjas es un día cerrado", () => {
    expect(outOfRangeReason([], null)).toBe("closed_day");
    expect(outOfRangeReason([], new Set(["10:00"]))).toBe("closed_day");
  });

  it("día abierto y sin hora dicha: dentro de rango", () => {
    expect(outOfRangeReason(OFFICE, null)).toBeNull();
  });

  it("una hora dentro de la franja no avisa; fuera sí", () => {
    expect(outOfRangeReason(OFFICE, new Set(["10:00"]))).toBeNull();
    expect(outOfRangeReason(OFFICE, new Set(["20:00"]))).toBe("outside_hours");
    expect(outOfRangeReason(OFFICE, new Set(["18:00"]))).toBe("outside_hours"); // la franja termina a las 18:00
    expect(outOfRangeReason(OFFICE, new Set(["09:00"]))).toBeNull();
  });

  it("«a las 8» puede ser 8 am o 8 pm: basta con que UNA lectura caiga dentro", () => {
    expect(outOfRangeReason([{ start: "08:00", end: "12:00" }], new Set(["08:00", "20:00"]))).toBeNull();
    expect(outOfRangeReason([{ start: "13:00", end: "17:00" }], new Set(["08:00", "20:00"]))).toBe("outside_hours");
  });

  it("varias franjas (comida en medio)", () => {
    const split = [
      { start: "09:00", end: "13:00" },
      { start: "15:00", end: "19:00" },
    ];
    expect(outOfRangeReason(split, new Set(["14:00"]))).toBe("outside_hours");
    expect(outOfRangeReason(split, new Set(["16:00"]))).toBeNull();
  });
});

describe("lo que dice el cliente → horas posibles", () => {
  it("«a las 9 pm» es 21:00 y queda fuera de una oficina de 9 a 18", () => {
    const t = timeTargets("quiero cita mañana a las 9 pm");
    expect(t).not.toBeNull();
    expect(outOfRangeReason(OFFICE, t)).toBe("outside_hours");
  });
  it("«a las 10» cae dentro (10 am)", () => {
    expect(outOfRangeReason(OFFICE, timeTargets("a las 10"))).toBeNull();
  });
  it("sin hora en el mensaje no hay objetivos", () => {
    expect(timeTargets("hola, quiero agendar")).toBeNull();
  });
});

describe("texto del aviso", () => {
  it("hora en 12 h", () => {
    expect(clockLabel("21:00")).toBe("9:00 pm");
    expect(clockLabel("00:30")).toBe("12:30 am");
    expect(clockLabel("12:00")).toBe("12:00 pm");
  });
  it("la lectura más probable de «a las 8» es la de la mañana", () => {
    expect(mostLikely(new Set(["08:00", "20:00"]))).toBe("08:00");
    expect(mostLikely(new Set(["21:00"]))).toBe("21:00");
  });
});

describe("createThrottle", () => {
  it("deja pasar la primera vez y calla hasta que vence el plazo", () => {
    const ok = createThrottle(1000);
    expect(ok("a", 0)).toBe(true);
    expect(ok("a", 500)).toBe(false);
    expect(ok("b", 500)).toBe(true);
    expect(ok("a", 1500)).toBe(true);
  });
});

describe("avisos nuevos en la configuración", () => {
  it("existen y arrancan APAGADOS", () => {
    const ids = NOTIFY_EVENTS.map((e) => e.id);
    expect(ids).toContain("booking_out_of_range");
    expect(ids).toContain("comments_pending");
    const cfg = parseNotifyConfig({});
    expect(cfg.booking_out_of_range.enabled).toBe(false);
    expect(cfg.comments_pending.enabled).toBe(false);
  });
});
