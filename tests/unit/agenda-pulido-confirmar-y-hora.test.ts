import { describe, expect, it } from "vitest";
import { bookingAnswerText, bookingTalkKind } from "@/server/agenda/booking-talk";
import { requestedTimeIsMissing } from "@/server/agenda/choose-slot";

/**
 * Pulido del agendador (sirve a cualquier giro):
 *  - con una cita ya firme, un «sí, confírmame el cambio» suelto se contesta con la cita (antes volvía a pegar horarios);
 *  - si el cliente pidió una hora que no se ofrece, se le dice (antes veía otras horas sin explicación).
 */

describe("«confírmala» suelto con una cita ya firme", () => {
  it.each([
    "Sí, confírmame el cambio",
    "confírmala",
    "ok confírmalo por favor",
    "si confirmame la cita",
    "Perfecto, confírmame el horario",
  ])("%s → confirm", (t) => expect(bookingTalkKind(t)).toBe("confirm"));

  it.each([
    "Confírmala a las 12:00", // trae una hora: es elegir horario, no repetir
    "¿ya me confirmaste mi cita?", // pregunta por su cita: «about»
    "confírmame el precio",
    "quiero cambiar mi cita",
  ])("%s → no es «confirm»", (t) => expect(bookingTalkKind(t)).not.toBe("confirm"));

  it("la respuesta dice que ya está confirmada, con la cita real", () => {
    const txt = bookingAnswerText("confirm", { serviceName: "Limpieza", label: "vie 30 oct, 15:00", professionalName: "Ana" });
    expect(txt).toContain("ya está confirmada");
    expect(txt).toContain("Limpieza");
    expect(txt).toContain("vie 30 oct, 15:00");
    expect(txt).toContain("Ana");
  });
});

describe("requestedTimeIsMissing", () => {
  const shown = [
    { dayIso: "2026-10-30", time: "13:00" },
    { dayIso: "2026-10-30", time: "13:30" },
    { dayIso: "2026-10-31", time: "10:00" },
  ];
  const day = "2026-10-30";

  it("la hora pedida no está entre las ofrecidas ese día", () => {
    expect(requestedTimeIsMissing({ text: "quiero a las 12:00", shown, dayIso: day })).toBe(true);
    expect(requestedTimeIsMissing({ text: "hoy a las 8 de la mañana", shown, dayIso: day })).toBe(true);
  });

  it("la hora sí se ofrece (con am/pm ambiguo basta una coincidencia)", () => {
    expect(requestedTimeIsMissing({ text: "a las 13:30", shown, dayIso: day })).toBe(false);
    expect(requestedTimeIsMissing({ text: "a la 1 de la tarde", shown, dayIso: day })).toBe(false);
  });

  it("solo cuenta el día al que se refiere", () => {
    expect(requestedTimeIsMissing({ text: "a las 10:00", shown, dayIso: day })).toBe(true);
    expect(requestedTimeIsMissing({ text: "a las 10:00", shown, dayIso: "2026-10-31" })).toBe(false);
  });

  it("sin hora pedida, con pregunta o sin horarios ese día no avisa", () => {
    expect(requestedTimeIsMissing({ text: "quiero una cita mañana", shown, dayIso: day })).toBe(false);
    expect(requestedTimeIsMissing({ text: "¿tienen a las 12:00?", shown, dayIso: day })).toBe(false);
    expect(requestedTimeIsMissing({ text: "a las 12:00", shown: [], dayIso: day })).toBe(false);
    expect(requestedTimeIsMissing({ text: null, shown, dayIso: day })).toBe(false);
    expect(requestedTimeIsMissing({ text: "a las 12:00", shown, dayIso: null })).toBe(false);
  });
});
