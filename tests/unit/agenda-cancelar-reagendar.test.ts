import { beforeEach, describe, expect, it, vi } from "vitest";

const rescheduleForConversation = vi.fn();
const cancelForConversation = vi.fn();

vi.mock("@/server/agenda/service", async () => {
  class BookingError extends Error {
    code: string;
    slots: { startUtc: string; label: string }[];
    constructor(code: string, message: string, slots: { startUtc: string; label: string }[] = []) {
      super(message);
      this.code = code;
      this.slots = slots;
    }
  }
  return {
    BookingError,
    createSessionBooking: vi.fn(),
    findNextActiveSession: vi.fn(),
    describeBooking: vi.fn(async () => ({
      nombre: "Laura",
      servicio: "Servicio A",
      fecha: "Viernes 9 de octubre",
      hora: "11:00 a.m.",
      profesional: "Elena",
      lugar: "Negocio Ejemplo",
      direccion: "Plaza Lázaro, local 13",
      mapa: null,
      enlace: null,
    })),
    rescheduleForConversation: (...a: unknown[]) => rescheduleForConversation(...a),
    cancelForConversation: (...a: unknown[]) => cancelForConversation(...a),
  };
});

vi.mock("@/server/agenda/settings", () => ({
  getSettings: vi.fn(async () => ({
    confirmationMessage: null,
    rescheduleMessage: null,
    cancelMessage: null,
    timezone: "America/Mexico_City",
  })),
}));

import { agentActionSchema, degradeAction } from "@/server/ai/actions";
import { mapaDeHuecosParaModelo } from "@/server/agenda/offers";
import { buildAgentSystemPrompt } from "@/server/ai/prompts";
import { cancelSlot, rescheduleSlot } from "@/server/agenda/agent";
import { BookingError } from "@/server/agenda/service";
import { NO_ACTIVE_BOOKING_PREFIX, wantsReschedule } from "@/server/agenda/intents";
import { mentionsAnyName, wantsOtherPerson } from "@/lib/other-person-request";

describe("esquema: reschedule_booking / cancel_booking", () => {
  it("con agenda existen; sin agenda el modelo ni puede nombrarlas", () => {
    const con = agentActionSchema({ agenda: true, pagos: false });
    const sin = agentActionSchema({ agenda: false, pagos: false });
    const mover = { action: "reschedule_booking", startUtc: "2026-10-08T17:00:00.000Z" };
    const cancelar = { action: "cancel_booking", reply: "Listo" };
    expect(con.safeParse(mover).success).toBe(true);
    expect(con.safeParse(cancelar).success).toBe(true);
    expect(sin.safeParse(mover).success).toBe(false);
    expect(sin.safeParse(cancelar).success).toBe(false);
  });

  it("reschedule_booking exige startUtc", () => {
    const con = agentActionSchema({ agenda: true, pagos: false });
    expect(con.safeParse({ action: "reschedule_booking" }).success).toBe(false);
  });

  it("degradeAction las convierte en reply/none", () => {
    expect(degradeAction({ action: "cancel_booking", reply: "Un momento" })).toEqual({
      action: "reply",
      text: "Un momento",
    });
    expect(degradeAction({ action: "reschedule_booking", startUtc: "x" })).toEqual({ action: "none" });
  });
});

describe("prompt del agente", () => {
  const baseInput = {
    profile: {
      name: "Dani",
      promptMode: "structured",
      responseLength: "normal",
      useEmojis: true,
      neverSilent: true,
    } as never,
    kb: [],
    stages: [{ id: "s1", name: "Nuevo", kind: "open" }] as never,
    agenda: true,
    agendaToday: "2026-10-07 (miércoles)",
  };

  it("con cita actual: expone las acciones y exige confirmar antes de cancelar", () => {
    const p = buildAgentSystemPrompt({
      ...baseInput,
      agendaBookingActual: {
        label: "jue 8 oct, 16:00",
        serviceName: "Servicio A",
        professionalName: "Elena",
      },
    });
    expect(p).toContain("CITA ACTUAL DE ESTE CLIENTE: jue 8 oct, 16:00 · Servicio A · con Elena");
    expect(p).toContain('"action":"reschedule_booking"');
    expect(p).toContain('"action":"cancel_booking"');
    expect(p).toContain('"professional":"Elena"');
    expect(p).toContain("confirma UNA vez con la fecha exacta antes de cancel_booking");
    expect(p).not.toContain("handoff: esa decisión no es tuya");
  });

  it("sin cita actual: no ofrece las acciones ni inventa una cita", () => {
    const p = buildAgentSystemPrompt(baseInput);
    expect(p).not.toContain('"action":"reschedule_booking"');
    expect(p).not.toContain('"action":"cancel_booking"');
    expect(p).not.toContain("CITA ACTUAL DE ESTE CLIENTE");
    expect(p).toContain("NO aparece una CITA ACTUAL");
  });

  it("sin cita vigente: prohíbe recordar una cita vieja del historial (era «mañana» hace dos semanas)", () => {
    const sin = buildAgentSystemPrompt({ ...baseInput, agendaToday: "2026-10-28 (miércoles)" });
    expect(sin).toContain("NO TIENE NINGUNA CITA VIGENTE");
    const con = buildAgentSystemPrompt({
      ...baseInput,
      agendaToday: "2026-10-28 (miércoles)",
      agendaBookingActual: { label: "jue 29 oct, 11:00", serviceName: "Limpieza", professionalName: "Fernanda" },
    });
    expect(con).not.toContain("NO TIENE NINGUNA CITA VIGENTE");
  });
});

describe("mapa de huecos con cita activa", () => {
  const ofertas = [{ startUtc: "2026-10-08T22:00:00.000Z", label: "jue 8 oct, 16:00" }];
  const elegido = { startUtc: ofertas[0]!.startUtc, label: ofertas[0]!.label };

  it("cliente con cita → la elección significa reschedule_booking", () => {
    const m = mapaDeHuecosParaModelo(ofertas, elegido, true)!;
    expect(m).toContain("reschedule_booking");
  });

  it("cliente sin cita → book_slot como siempre", () => {
    const m = mapaDeHuecosParaModelo(ofertas, elegido)!;
    expect(m).toContain("book_slot con ESE startUtc");
    expect(m).not.toContain("reschedule_booking");
  });
});

describe("motor del agente: rescheduleSlot / cancelSlot", () => {
  beforeEach(() => {
    rescheduleForConversation.mockReset();
    cancelForConversation.mockReset();
  });

  it("reagendar OK → confirmación con el servicio", async () => {
    rescheduleForConversation.mockResolvedValue({
      booking: { serviceName: "Servicio A" },
      meetingLink: null,
      label: "vie 9 oct, 11:00",
    });
    const t = await rescheduleSlot({ organizationId: "o", conversationId: "c", startUtc: "x" });
    expect(t.ok).toBe(true);
    expect(t.text).toContain("Tu cita se movió, Laura");
    expect(t.text).toContain("Servicio: Servicio A");
    expect(t.text).toContain("Hora: 11:00 a.m.");
    expect(t.text).toContain("Lugar: Negocio Ejemplo");
  });

  it("reagendar a un hueco ocupado → re-ofrece alternativas reales, no mueve", async () => {
    rescheduleForConversation.mockRejectedValue(
      new BookingError("slot_taken", "x", [{ startUtc: "u", label: "vie 9 oct, 12:00" }] as never)
    );
    const t = await rescheduleSlot({ organizationId: "o", conversationId: "c", startUtc: "x" });
    expect(t.ok).toBe(false);
    expect(t.text).toContain("vie 9 oct, 12:00");
  });

  it("reagendar sin cita activa → lo dice, no inventa", async () => {
    rescheduleForConversation.mockRejectedValue(new BookingError("not_found", "x"));
    const t = await rescheduleSlot({ organizationId: "o", conversationId: "c", startUtc: "x" });
    expect(t.ok).toBe(false);
    expect(t.text).toContain("No encuentro una cita activa");
  });

  it("cancelar OK → mensaje de cancelación con los datos de la cita cancelada", async () => {
    cancelForConversation.mockResolvedValue({ booking: {}, label: "jue 8 oct, 16:00" });
    const t = await cancelSlot({ organizationId: "o", conversationId: "c" });
    expect(t.ok).toBe(true);
    expect(t.text).toContain("Tu cita fue cancelada, Laura");
    expect(t.text).toContain("Fecha: Viernes 9 de octubre");
  });

  it("cancelar sin cita activa → ok:false, sin errores", async () => {
    cancelForConversation.mockRejectedValue(new BookingError("not_found", "x"));
    const t = await cancelSlot({ organizationId: "o", conversationId: "c" });
    expect(t.ok).toBe(false);
  });

  it("un error inesperado no se traga: se propaga para que el pipeline degrade", async () => {
    cancelForConversation.mockRejectedValue(new Error("db caída"));
    await expect(cancelSlot({ organizationId: "o", conversationId: "c" })).rejects.toThrow("db caída");
  });
});

describe("reagendar sin cita vigente", () => {
  it("«¿La podemos reagendar?» se reconoce como pedido de mover la cita", () => {
    expect(wantsReschedule("La podemos reagendar ?")).toBe(true);
    expect(wantsReschedule("Gracias")).toBe(false);
  });

  it("el aviso tiene un inicio fijo para no repetirlo en el siguiente turno", () => {
    expect(NO_ACTIVE_BOOKING_PREFIX).toMatch(/cita vigente/);
  });
});

describe("cambiar de persona con «a su profesional de siempre»", () => {
  const equipo = ["Dra. Fernanda Martínez", "MELISSA RODRIGUEZ"];

  it("pedir «otra persona» sin nombrar a nadie se reconoce (se le listan las demás)", () => {
    expect(wantsOtherPerson("mejor con otra doctora")).toBe(true);
    expect(mentionsAnyName("mejor con otra doctora", equipo)).toBe(false);
  });

  it("nombrar a alguien se respeta (no se fija a la de siempre)", () => {
    expect(mentionsAnyName("prefiero con Melissa", equipo)).toBe(true);
    expect(mentionsAnyName("pero estaba con Fernanda", equipo)).toBe(true);
  });

  it("un mensaje normal no pide cambiar", () => {
    expect(wantsOtherPerson("el sábado a las 12")).toBe(false);
  });
});
