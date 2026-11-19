import { describe, expect, it } from "vitest";
import { detectHoursQuestion } from "@/server/ai/topic-answers";
import { publicWeeklyHours, summarizeWeeklyHours } from "@/lib/closed-day";

describe("«¿qué horarios tienen disponibles?» pide huecos, no el horario general", () => {
  it("las preguntas de disponibilidad NO se contestan con el horario de atención", () => {
    expect(detectHoursQuestion("¿Qué horarios tienen disponibles?")).toBe(false);
    expect(detectHoursQuestion("que horarios tienen libres")).toBe(false);
    expect(detectHoursQuestion("¿hay huecos esta semana, qué horarios?")).toBe(false);
  });

  it("las preguntas de horario de atención siguen contestándose por código", () => {
    expect(detectHoursQuestion("¿Qué horario tienen?")).toBe(true);
    expect(detectHoursQuestion("¿a qué hora abren?")).toBe(true);
  });
});

describe("publicWeeklyHours: el horario que se le dice al cliente", () => {
  const business = { mon: [{ start: "09:00", end: "18:00" }], sat: [{ start: "10:00", end: "14:00" }] };
  const irwing = {
    mon: [{ start: "08:00", end: "16:00" }],
    sat: [{ start: "10:00", end: "14:00" }],
  };

  it("si todas las personas tienen horario propio, el horario por defecto del negocio no se mezcla", () => {
    const s = summarizeWeeklyHours(publicWeeklyHours(business, [irwing]));
    expect(s).toBe("lunes de 08:00 a 16:00 hrs; sábado de 10:00 a 14:00 hrs");
    expect(s).not.toContain("18:00");
  });

  it("si alguna persona no tiene horario propio, hereda el del negocio y vale la unión", () => {
    const s = summarizeWeeklyHours(publicWeeklyHours(business, [irwing, null]));
    expect(s).toContain("08:00 a 18:00");
  });

  it("sin personas, el horario es el del negocio", () => {
    expect(summarizeWeeklyHours(publicWeeklyHours(business, []))).toContain("09:00 a 18:00");
  });
});
