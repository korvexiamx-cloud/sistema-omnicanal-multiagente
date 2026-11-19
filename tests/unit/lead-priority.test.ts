import { describe, expect, it } from "vitest";
import { autoPriority, HOT_DAYS, STALE_DAYS, type PrioritySignals } from "@/lib/lead-priority";
import { effectiveStatus } from "@/server/leads/items";

const now = new Date("2026-10-08T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

const base: PrioritySignals = {
  kind: "open",
  isStaff: false,
  openRank: 0,
  lastActivityAt: daysAgo(0),
  hasUpcomingBooking: false,
  hasPendingPayment: false,
  now,
};
const p = (over: Partial<PrioritySignals>) => autoPriority({ ...base, ...over });

describe("prioridad automática", () => {
  it("STAFF y PERDIDO no llevan prioridad, ni con una cita próxima", () => {
    expect(p({ isStaff: true })).toBeNull();
    expect(p({ isStaff: true, hasUpcomingBooking: true })).toBeNull();
    expect(p({ kind: "lost", hasPendingPayment: true })).toBeNull();
  });

  it("una cita próxima o un cobro pendiente es ALTA, en cualquier etapa abierta o ganada", () => {
    expect(p({ hasUpcomingBooking: true })).toBe("alta");
    expect(p({ hasPendingPayment: true, openRank: 0 })).toBe("alta");
    expect(p({ kind: "won", hasUpcomingBooking: true })).toBe("alta");
  });

  it("CLIENTE sin nada pendiente no lleva prioridad", () => {
    expect(p({ kind: "won" })).toBeNull();
  });

  it("sin actividad hace STALE_DAYS o más es BAJA, aunque esté en una etapa avanzada", () => {
    expect(p({ openRank: 2, lastActivityAt: daysAgo(STALE_DAYS) })).toBe("baja");
    expect(p({ openRank: 1, lastActivityAt: daysAgo(STALE_DAYS + 5) })).toBe("baja");
  });

  it("por posición entre las etapas abiertas: 1.ª BAJA, 2.ª MEDIA, 3.ª+ ALTA si hay actividad reciente", () => {
    expect(p({ openRank: 0 })).toBe("baja");
    expect(p({ openRank: 1 })).toBe("media");
    expect(p({ openRank: 2, lastActivityAt: daysAgo(HOT_DAYS) })).toBe("alta");
    expect(p({ openRank: 2, lastActivityAt: daysAgo(HOT_DAYS + 1) })).toBe("media");
  });
});

describe("estado del historial de servicios", () => {
  it("con cita, manda la cita", () => {
    expect(effectiveStatus({ status: "interesado", bookingStatus: "agendada" })).toBe("agendado");
    expect(effectiveStatus({ status: "agendado", bookingStatus: "realizada" })).toBe("comprado");
    expect(effectiveStatus({ status: "agendado", bookingStatus: "cancelada" })).toBe("cancelado");
    expect(effectiveStatus({ status: "agendado", bookingStatus: "no_show" })).toBe("cancelado");
  });

  it("sin cita, el estado capturado", () => {
    expect(effectiveStatus({ status: "comprado", bookingStatus: null })).toBe("comprado");
    expect(effectiveStatus({ status: "interesado", bookingStatus: null })).toBe("interesado");
  });
});

describe("prioridad: escalamiento a persona", () => {
  it("un escalamiento vigente es ALTA aunque esté en NUEVO; CLIENTE y PERDIDO no cambian", () => {
    expect(autoPriority({ ...base, hasHumanHandoff: true })).toBe("alta");
    expect(autoPriority({ ...base, kind: "won", hasHumanHandoff: true })).toBeNull();
    expect(autoPriority({ ...base, kind: "lost", hasHumanHandoff: true })).toBeNull();
  });
});
