import { describe, expect, it } from "vitest";
import { detectInfoTopic } from "@/server/ai/direct-answers";
import { detectUrgency } from "@/lib/urgency-intent";
import { dayLabelOf, effectiveWeeklyHours, noSlotsNote, summarizeWeeklyHours } from "@/lib/closed-day";
import type { WeeklyHours } from "@/lib/pro-agenda";

const day = [{ start: "10:00", end: "18:00" }];
const MON_SAT: WeeklyHours = { mon: day, tue: day, wed: day, thu: day, fri: day, sat: day };

describe("preguntas dobles no se quedan con la respuesta fija", () => {
  it("una sola pregunta de ubicación sigue contestándola el código", () => {
    expect(detectInfoTopic("¿Dónde están ubicados?")).toBe("ubicacion");
    expect(detectInfoTopic("cómo llego")).toBe("ubicacion");
    expect(detectInfoTopic("¿Qué servicios tienen?")).toBe("servicios");
  });

  it.each([
    "¿Dónde están ubicados? ¿hay estacionamiento?",
    "dónde están y tienen estacionamiento",
    "ubicación y a qué hora abren",
    "dónde quedan y aceptan tarjeta",
  ])("con otra pregunta pegada decide el modelo: %s", (t) => {
    expect(detectInfoTopic(t)).toBeNull();
  });
});

describe("detectUrgency", () => {
  it("solo prisa = rush", () => {
    expect(detectUrgency(["necesito cita urgente"])).toBe("rush");
  });
  it("sin señales o muy atrás = null", () => {
    expect(detectUrgency(["hola quiero el Servicio A"])).toBeNull();
    expect(detectUrgency(["hola", "gracias", "necesito cita urgente"])).toBeNull();
    // Ya no hay orientación médica: el dolor no se interpreta.
    expect(detectUrgency(["me duele mucho"])).toBeNull();
    expect(detectUrgency(undefined)).toBeNull();
  });
  it("«golpe» no cuenta (en un taller es el motivo normal)", () => {
    expect(detectUrgency(["le dieron un golpe a mi carro"])).toBeNull();
  });
});

describe("explicar un día sin lugar", () => {
  it("dayLabelOf calcula el día de la semana", () => {
    expect(dayLabelOf("2026-10-11")).toEqual({ key: "sun", label: "domingo 11 de octubre" });
    expect(dayLabelOf("nope")).toBeNull();
  });

  it("summarizeWeeklyHours agrupa días seguidos", () => {
    expect(summarizeWeeklyHours(MON_SAT)).toBe("lunes a sábado de 10:00 a 18:00 hrs");
    expect(summarizeWeeklyHours({ mon: day, wed: day })).toBe("lunes de 10:00 a 18:00 hrs; miércoles de 10:00 a 18:00 hrs");
    expect(summarizeWeeklyHours({})).toBeNull();
  });

  it("effectiveWeeklyHours une el horario del negocio con el de las personas", () => {
    const h = effectiveWeeklyHours({ mon: [{ start: "09:00", end: "13:00" }] }, [
      { mon: [{ start: "10:00", end: "18:00" }], sun: [{ start: "10:00", end: "12:00" }] },
      null,
    ]);
    expect(h.mon).toEqual([{ start: "09:00", end: "18:00" }]);
    expect(h.sun).toEqual([{ start: "10:00", end: "12:00" }]);
    expect(h.tue).toBeUndefined();
  });

  it("día cerrado: dice el motivo del negocio, el horario real y ofrece lo cercano", () => {
    const t = noSlotsNote({
      dayISO: "2026-10-11",
      hours: MON_SAT,
      closedDaysNote: "Los domingos descansamos para atenderte mejor el resto de la semana.",
      hasAlternatives: true,
    });
    expect(t).toContain("domingo 11 de octubre no tenemos atención");
    expect(t).toContain("lunes a sábado de 10:00 a 18:00 hrs");
    expect(t).toContain("descansamos");
    expect(t).toContain("horarios más cercanos");
  });

  it("día abierto pero lleno: no dice que está cerrado", () => {
    const t = noSlotsNote({ dayISO: "2026-10-12", hours: MON_SAT, hasAlternatives: true });
    expect(t).toContain("ya no tenemos horarios disponibles");
    expect(t).not.toContain("no tenemos atención");
  });

  it("con prisa: empatía neutra, sin orientación médica ni de emergencia", () => {
    const t = noSlotsNote({ dayISO: "2026-10-11", hours: MON_SAT, urgency: "rush", hasAlternatives: true });
    expect(t.startsWith("Entiendo que es urgente")).toBe(true);
    expect(t).not.toMatch(/911|urgencias m[eé]dicas/i);
  });

  it("sin nada que ofrecer pregunta por otra fecha", () => {
    const t = noSlotsNote({ dayISO: "2026-10-12", hours: MON_SAT, hasAlternatives: false });
    expect(t).toContain("otra fecha");
  });
});
