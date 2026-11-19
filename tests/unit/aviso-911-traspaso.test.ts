import { describe, expect, it } from "vitest";
import { EMERGENCY_NOTICE_TEXT, withEmergencyNotice } from "@/lib/handoff-farewell";

const FAREWELL = "Lamento mucho que estés así. Una persona del equipo te atenderá por este mismo chat.";

describe("withEmergencyNotice", () => {
  it("antepone el aviso de urgencias cuando el cliente describe una emergencia", () => {
    const casos = [
      "Ahora siento que me cuesta respirar",
      "No puedo respirar bien",
      "tengo dificultad para tragar",
      "siento dolor fuerte en el pecho",
      "me ahogo",
      "tengo falta de aire",
    ];
    for (const texto of casos) {
      const r = withEmergencyNotice(FAREWELL, texto);
      expect(r?.startsWith(EMERGENCY_NOTICE_TEXT)).toBe(true);
      expect(r?.endsWith(FAREWELL)).toBe(true);
    }
  });

  it("sin emergencia no cambia nada", () => {
    for (const texto of ["Quiero hablar con una persona", "Me duele una muela", "No puedo pagar hoy", "Quiero cambiar mi cita"]) {
      expect(withEmergencyNotice(FAREWELL, texto)).toBe(FAREWELL);
    }
  });

  it("no repite el aviso si la despedida ya manda a urgencias o al 911", () => {
    const ya = "Acude de inmediato a urgencias o llama al 911. Una persona del equipo te atiende.";
    expect(withEmergencyNotice(ya, "no puedo respirar")).toBe(ya);
  });

  it("sin despedida (correo) no inventa un mensaje", () => {
    expect(withEmergencyNotice(null, "no puedo respirar")).toBeNull();
  });

  it("sin texto del cliente deja la despedida como estaba", () => {
    expect(withEmergencyNotice(FAREWELL, null)).toBe(FAREWELL);
    expect(withEmergencyNotice(FAREWELL, undefined)).toBe(FAREWELL);
  });
});
