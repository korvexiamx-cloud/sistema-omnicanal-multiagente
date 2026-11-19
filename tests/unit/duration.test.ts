import { describe, expect, it } from "vitest";
import { parseDurationMinutes } from "@/lib/duration";

describe("parseDurationMinutes", () => {
  it("lee minutos y horas", () => {
    expect(parseDurationMinutes("45 min")).toBe(45);
    expect(parseDurationMinutes("90 minutos")).toBe(90);
    expect(parseDurationMinutes("1 hora")).toBe(60);
    expect(parseDurationMinutes("1.5 horas")).toBe(90);
    expect(parseDurationMinutes("3 horas")).toBe(180);
    expect(parseDurationMinutes("1h 30")).toBe(90);
    expect(parseDurationMinutes("2 h")).toBe(120);
  });
  it("ignora lo que no es duración de cita", () => {
    expect(parseDurationMinutes("5 días / 4 noches")).toBeNull();
    expect(parseDurationMinutes("8 semanas · 40 horas")).toBeNull();
    expect(parseDurationMinutes("18 a 24 meses")).toBeNull();
    expect(parseDurationMinutes("")).toBeNull();
    expect(parseDurationMinutes(null)).toBeNull();
  });
});
