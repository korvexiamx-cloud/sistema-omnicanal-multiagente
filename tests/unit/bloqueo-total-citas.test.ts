import { describe, expect, it } from "vitest";
import { buildAgentSystemPrompt } from "@/server/ai/prompts";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";

/**
 * Bloqueo TOTAL de citas (Ajustes → Agenda → «Bloquear todas las citas»): sirve a cualquier giro.
 * Apagado de fábrica; encendido, el prompt trae una regla dura y no habla de horarios.
 */
describe("bloqueo total de citas", () => {
  const base = {
    profile: {
      name: "Dani",
      promptMode: "structured",
      responseLength: "normal",
      useEmojis: true,
      neverSilent: true,
    } as never,
    kb: [],
    stages: [{ id: "s1", name: "Nuevo", kind: "open" }] as never,
  };

  it("de fábrica NO está bloqueado: ningún negocio existente cambia", () => {
    expect(DEFAULT_CALENDAR_SETTINGS.appointmentsBlocked).toBe(false);
    expect(buildAgentSystemPrompt({ ...base, agenda: true, agendaToday: "2026-10-07 (miércoles)" })).not.toContain(
      "SIN CITAS (regla dura)"
    );
  });

  it("bloqueado: regla dura sin citas y sin acciones de agenda", () => {
    const p = buildAgentSystemPrompt({ ...base, agenda: false, noAppointments: true });
    expect(p).toContain("SIN CITAS (regla dura)");
    expect(p).toContain("NUNCA ofrezcas, propongas, confirmes, muevas ni canceles una cita");
    expect(p).not.toContain('"action":"offer_slots"');
    expect(p).not.toContain('"action":"book_slot"');
    expect(p).not.toContain('"action":"cancel_booking"');
  });

  it("la regla es genérica: no nombra a ningún negocio", () => {
    const p = buildAgentSystemPrompt({ ...base, agenda: false, noAppointments: true });
    const rule = p.split("\n").find((l) => l.includes("SIN CITAS (regla dura)")) ?? "";
    expect(rule).not.toMatch(/crm|zo[ée]/i);
  });
});
