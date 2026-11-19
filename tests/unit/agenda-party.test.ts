import { describe, expect, it } from "vitest";
import { MAX_PARTY, normalizeParty, partyAmount, partyLabel, partyMinutes } from "@/lib/agenda-party";

describe("personas en una cita", () => {
  it("normaliza a un entero entre 1 y el tope; lo raro vale 1", () => {
    expect(normalizeParty(undefined)).toBe(1);
    expect(normalizeParty(null)).toBe(1);
    expect(normalizeParty("abc")).toBe(1);
    expect(normalizeParty(0)).toBe(1);
    expect(normalizeParty(-3)).toBe(1);
    expect(normalizeParty(2.6)).toBe(3);
    expect(normalizeParty("4")).toBe(4);
    expect(normalizeParty(999)).toBe(MAX_PARTY);
  });

  it("con los valores de fábrica (0 min extra, precio fijo) un grupo no cambia nada", () => {
    expect(partyMinutes(60, 0, 1)).toBe(60);
    expect(partyMinutes(60, 0, 5)).toBe(60);
    expect(partyAmount(20000, false, 1)).toBe(20000);
    expect(partyAmount(20000, false, 5)).toBe(20000);
  });

  it("el ejemplo del dueño: 200 y 1 hora; para 2 personas, 400 y 2 horas", () => {
    // minutos extra por persona = la duración del servicio, y se cobra por persona
    expect(partyMinutes(60, 60, 2)).toBe(120);
    expect(partyAmount(20000, true, 2)).toBe(40000);
    expect(partyMinutes(60, 60, 3)).toBe(180);
    expect(partyAmount(20000, true, 3)).toBe(60000);
  });

  it("la duración y el precio se configuran por separado", () => {
    // clase en grupo: cobra por persona pero dura lo mismo
    expect(partyMinutes(60, 0, 4)).toBe(60);
    expect(partyAmount(15000, true, 4)).toBe(60000);
    // masaje en pareja: dura más pero el precio es fijo
    expect(partyMinutes(60, 30, 2)).toBe(90);
    expect(partyAmount(90000, false, 2)).toBe(90000);
  });

  it("la etiqueta solo aparece con más de una persona", () => {
    expect(partyLabel(1)).toBe("");
    expect(partyLabel(2)).toBe("2 personas");
  });
});
