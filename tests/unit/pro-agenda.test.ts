import { describe, expect, it } from "vitest";
import { applyBreak, fitsHours, summarizeHours, validateHours, type WeeklyHours } from "@/lib/pro-agenda";

const base: WeeklyHours = {
  mon: [{ start: "09:00", end: "18:00" }],
  tue: [{ start: "09:00", end: "18:00" }],
  sat: [{ start: "09:00", end: "13:00" }],
};

describe("fitsHours", () => {
  it("cabe dentro de un tramo y no cuando cruza el cierre", () => {
    expect(fitsHours(base, "mon", 9 * 60, 60)).toBe(true);
    expect(fitsHours(base, "mon", 17 * 60 + 30, 60)).toBe(false);
    expect(fitsHours(base, "sun", 10 * 60, 30)).toBe(false);
  });
  it("una cita que cruza un descanso NO cabe", () => {
    const split: WeeklyHours = { mon: [{ start: "09:00", end: "14:00" }, { start: "15:00", end: "18:00" }] };
    expect(fitsHours(split, "mon", 13 * 60 + 30, 60)).toBe(false);
    expect(fitsHours(split, "mon", 15 * 60, 60)).toBe(true);
  });
});

describe("applyBreak", () => {
  it("parte el tramo en dos y respeta los días cerrados", () => {
    const out = applyBreak(base, { start: "14:00", end: "15:00" });
    expect(out.mon).toEqual([{ start: "09:00", end: "14:00" }, { start: "15:00", end: "18:00" }]);
    expect(out.sat).toEqual([{ start: "09:00", end: "13:00" }]);
    expect(out.wed).toBeUndefined();
  });
  it("un descanso al borde recorta sin dejar tramos vacíos", () => {
    const out = applyBreak(base, { start: "17:00", end: "19:00" }, ["mon"]);
    expect(out.mon).toEqual([{ start: "09:00", end: "17:00" }]);
  });
  it("un descanso inválido no cambia nada", () => {
    expect(applyBreak(base, { start: "15:00", end: "14:00" })).toBe(base);
  });
});

describe("validateHours", () => {
  it("acepta un horario correcto", () => expect(validateHours(base)).toBeNull());
  it("rechaza cierre antes de apertura y traslapes", () => {
    expect(validateHours({ mon: [{ start: "10:00", end: "09:00" }] })).toMatch(/Lunes/);
    expect(validateHours({ mon: [{ start: "09:00", end: "12:00" }, { start: "11:00", end: "13:00" }] })).toMatch(/traslapan/);
  });
});

describe("summarizeHours", () => {
  it("junta días seguidos iguales", () => {
    expect(summarizeHours(base)).toBe("Lun–Mar 09:00–18:00 · Sáb 09:00–13:00");
    expect(summarizeHours({})).toBe("Sin horario (no atiende)");
  });
});
