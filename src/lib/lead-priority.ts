import type { PriorityValue } from "@/lib/types";

/**
 * Prioridad AUTOMÁTICA de un trato: una sola regla, en código, que sirve igual para cualquier giro (no depende de
 * nombres de etapa ni de campos del negocio, solo del tipo de etapa, su posición y señales del propio CRM).
 *
 *  - STAFF y PERDIDO: sin prioridad (no hay a quién perseguir).
 *  - ALTA: tiene una cita próxima o un cobro pendiente (hay algo que atender ya).
 *  - CLIENTE sin nada pendiente: sin prioridad (ya compró).
 *  - Sin actividad hace `STALE_DAYS` o más: BAJA.
 *  - Conversación escalada a una persona por el cliente o por el agente (pidió hablar con alguien): ALTA.
 *  - Etapa abierta 3.ª o posterior (p. ej. INTERESADO): ALTA si hubo actividad en los últimos `HOT_DAYS`, si no MEDIA.
 *  - Etapa abierta 2.ª (EN CONVERSACIÓN): MEDIA. Etapa abierta 1.ª (NUEVO): BAJA.
 */
export const STALE_DAYS = 7;
export const HOT_DAYS = 3;

export type PrioritySignals = {
  kind: "open" | "won" | "lost";
  isStaff: boolean;
  /** Lugar entre las etapas abiertas que no son STAFF, contado desde 0 por posición. */
  openRank: number;
  /** Última actividad del trato (o su creación si nunca hubo). */
  lastActivityAt: Date;
  hasUpcomingBooking: boolean;
  hasPendingPayment: boolean;
  /** Hay un escalamiento a persona vigente (el cliente o el agente lo pidió): señal clara de interés. */
  hasHumanHandoff?: boolean;
  now: Date;
};

export function autoPriority(s: PrioritySignals): PriorityValue | null {
  if (s.isStaff || s.kind === "lost") return null;
  if (s.hasUpcomingBooking || s.hasPendingPayment) return "alta";
  if (s.kind === "won") return null;
  if (s.hasHumanHandoff) return "alta";
  const days = (s.now.getTime() - s.lastActivityAt.getTime()) / 86_400_000;
  if (days >= STALE_DAYS) return "baja";
  if (s.openRank >= 2) return days <= HOT_DAYS ? "alta" : "media";
  if (s.openRank === 1) return "media";
  return "baja";
}
