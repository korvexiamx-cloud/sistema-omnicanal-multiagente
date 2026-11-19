import { describe, expect, it } from "vitest";
import { intersectWeeklyHours } from "@/server/agenda/availability";

describe("intersectWeeklyHours (agente ∩ ubicación)", () => {
  it("recorta al horario en que ambos están abiertos", () => {
    const agent = { mon: [{ start: "09:00", end: "18:00" }], tue: [{ start: "09:00", end: "18:00" }] };
    const place = { mon: [{ start: "10:00", end: "14:00" }] };
    expect(intersectWeeklyHours(agent, place)).toEqual({ mon: [{ start: "10:00", end: "14:00" }] });
  });

  it("un día cerrado en cualquiera de los dos queda cerrado", () => {
    expect(
      intersectWeeklyHours({ sat: [{ start: "09:00", end: "12:00" }] }, { mon: [{ start: "09:00", end: "12:00" }] })
    ).toEqual({});
  });

  it("maneja varias franjas (comida)", () => {
    const a = { wed: [{ start: "09:00", end: "13:00" }, { start: "15:00", end: "19:00" }] };
    const b = { wed: [{ start: "08:00", end: "17:00" }] };
    expect(intersectWeeklyHours(a, b)).toEqual({
      wed: [{ start: "09:00", end: "13:00" }, { start: "15:00", end: "17:00" }],
    });
  });
});
