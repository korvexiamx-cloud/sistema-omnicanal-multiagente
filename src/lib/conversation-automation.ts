/**
 * ¿Está activa la IA y están activos los seguimientos en ESTA conversación? Es la misma regla del panel de detalles de la
 * Bandeja (para que la lista y el panel digan siempre lo mismo):
 *  - IA activa = la IA no está apagada en la conversación Y no hay atención humana en curso.
 *  - Seguimientos activos = no se pausaron (el cliente dijo no, o lo está evaluando, o se pausaron a mano) Y la IA está
 *    activa: con atención humana el sistema nunca manda seguimientos, así que se muestran en pausa. Con una CITA
 *    PRÓXIMA agendada tampoco se manda ninguno (lo hace `baseEligibility` en `server/ai/followups.ts`): se ven en
 *    pausa y la IA sigue activa para mover o cancelar la cita.
 * Por correo no hay seguimientos (ahí nunca se le insiste a nadie), así que no se muestra ese estado.
 */
type AutomationInput = {
  aiEnabled: boolean;
  handoffAt: string | null;
  followupsPausedAt: string | null;
  channel?: string;
  /** ISO de la próxima cita agendada del contacto (null/ausente = no tiene). */
  nextBookingAt?: string | null;
};

type AutomationState = {
  ai: boolean;
  /** `null` = no aplica (correo). */
  followups: boolean | null;
  aiLabel: string;
  followupsLabel: string | null;
  aiTitle: string;
  followupsTitle: string | null;
};

export function conversationAutomation(c: AutomationInput): AutomationState {
  const ai = c.aiEnabled && !c.handoffAt;
  const followups = c.channel === "email" ? null : !c.followupsPausedAt && ai && !c.nextBookingAt;
  return {
    ai,
    followups,
    aiLabel: ai ? "IA activa" : "IA en pausa",
    followupsLabel: followups === null ? null : followups ? "Seguim. activos" : "Seguim. en pausa",
    aiTitle: ai
      ? "La IA está contestando esta conversación"
      : c.handoffAt
        ? "IA en pausa: hay atención humana"
        : "IA apagada en esta conversación",
    followupsTitle:
      followups === null
        ? null
        : followups
          ? "Los seguimientos automáticos están activos en esta conversación"
          : c.followupsPausedAt
            ? "Seguimientos en pausa: el cliente dijo no o está evaluando, o se pausaron a mano"
            : !ai
              ? "Seguimientos en pausa: hay atención humana o la IA está apagada en esta conversación"
              : "Seguimientos en pausa: ya tiene una cita agendada",
  };
}
