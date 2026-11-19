import { describe, expect, it } from "vitest";
import {
  CANCEL_CONFIRM_PREFIX,
  RESCHEDULE_INTRO,
  cancelConfirmText,
  flowStateFromLastOutbound,
  isAffirmative,
  isNegative,
  nextAgendaStep,
  wantsReschedule,
} from "@/server/agenda/intents";

const booking = { serviceName: "Servicio A", label: "jue 8 oct, 16:00", professionalName: "ELENA MARTINEZ" };

describe("detección de intención", () => {
  it("wantsReschedule", () => {
    for (const t of [
      "quiero cambiar mi cita",
      "Mejor quiero cambiar mi cita a otro horario",
      "puedo mover mi cita para el viernes",
      "necesito reagendar",
      "muévela a otro día",
      "¿hay otro horario?",
    ]) {
      expect(wantsReschedule(t), t).toBe(true);
    }
    for (const t of ["a las 10", "gracias", "quiero cancelar mi cita", "¿cuánto cuesta?"]) {
      expect(wantsReschedule(t), t).toBe(false);
    }
  });

  it("sí y no claros", () => {
    for (const t of ["Sí", "si, cancélala", "claro", "Confirmo", "ok", "dale"]) expect(isAffirmative(t), t).toBe(true);
    for (const t of ["No", "no gracias, mejor no", "déjala así", "ya no", "no la canceles"]) expect(isNegative(t), t).toBe(true);
    expect(isAffirmative("no sé")).toBe(false);
    expect(isNegative("sí, claro")).toBe(false);
  });
});

describe("estado del flujo desde el último mensaje del sistema", () => {
  it("reconoce la confirmación de cancelar y los horarios para mover", () => {
    expect(flowStateFromLastOutbound(cancelConfirmText(booking))).toBe("cancel_confirm");
    expect(flowStateFromLastOutbound(`${RESCHEDULE_INTRO}\n\n📅 mañana\n➡️ 12:00`)).toBe("reschedule_choice");
    expect(flowStateFromLastOutbound("Listo, tu cita quedó para el jueves")).toBeNull();
    expect(flowStateFromLastOutbound(null)).toBeNull();
  });

  it("la confirmación trae los datos reales de la cita", () => {
    const t = cancelConfirmText(booking);
    expect(t.startsWith(CANCEL_CONFIRM_PREFIX)).toBe(true);
    expect(t).toContain("Servicio A");
    expect(t).toContain("jue 8 oct, 16:00");
    expect(t).toContain("ELENA MARTINEZ");
  });
});

describe("nextAgendaStep", () => {
  const step = (text: string, state: Parameters<typeof nextAgendaStep>[0]["state"] = null, hasBooking = true) =>
    nextAgendaStep({ hasBooking, text, state }).kind;

  it("sin cita activa no interviene", () => {
    expect(step("quiero cancelar mi cita", null, false)).toBe("none");
    expect(step("sí", "cancel_confirm", false)).toBe("none");
  });

  it("cancelar: primero confirma, luego cancela solo con un sí", () => {
    expect(step("Mejor ya no voy a poder, cancélala por favor")).toBe("ask_cancel_confirm");
    expect(step("Sí", "cancel_confirm")).toBe("do_cancel");
    expect(step("no, mejor no", "cancel_confirm")).toBe("keep_booking");
    expect(step("mejor muévela a otro día", "cancel_confirm")).toBe("start_reschedule");
    expect(step("¿y cuánto cuesta una limpieza?", "cancel_confirm")).toBe("none");
  });

  it("reagendar: ofrece horarios y luego resuelve la elección", () => {
    expect(step("quiero cambiar mi cita")).toBe("start_reschedule");
    expect(step("a las 4 de la tarde", "reschedule_choice")).toBe("reschedule_choice");
    expect(step("el primero", "reschedule_choice")).toBe("reschedule_choice");
    expect(step("no, déjala como está", "reschedule_choice")).toBe("reschedule_declined");
    expect(step("mejor cancélala", "reschedule_choice")).toBe("ask_cancel_confirm");
  });

  it("mensajes normales no entran al flujo", () => {
    expect(step("gracias")).toBe("none");
    expect(step("¿dónde están ubicados?")).toBe("none");
    expect(step("a las 10", null)).toBe("none");
  });
});
