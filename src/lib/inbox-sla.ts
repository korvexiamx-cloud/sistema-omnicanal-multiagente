/**
 * Alerta de "sin respuesta humana": conversación que necesita a una persona
 * (el agente la escaló o la IA está apagada) y donde el último mensaje es del
 * cliente y lleva rato sin contestarse. Si la IA está atendiendo no cuenta:
 * ahí nadie humano tiene que responder.
 */
export const OVERDUE_AFTER_MINUTES = 15;

type SlaInput = {
  aiEnabled: boolean;
  handoffAt: string | null;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  /**
   * Con atención humana: ¿falta que una PERSONA conteste? (ver `isAwaitingHuman`).
   * Si viene, manda sobre `lastOutboundAt`: el «un asesor te ayudará» que escribe
   * la propia IA al escalar es un mensaje de salida, pero el cliente sigue esperando.
   */
  awaitingHuman?: boolean;
};

/** Minutos que lleva esperando respuesta humana, o null si no aplica. */
export function overdueMinutes(c: SlaInput, now: number = Date.now()): number | null {
  const needsHuman = Boolean(c.handoffAt) || !c.aiEnabled;
  if (!needsHuman || !c.lastInboundAt) return null;
  const inbound = Date.parse(c.lastInboundAt);
  if (Number.isNaN(inbound)) return null;
  if (c.handoffAt && c.awaitingHuman !== undefined) {
    if (!c.awaitingHuman) return null;
  } else if (c.lastOutboundAt && Date.parse(c.lastOutboundAt) >= inbound) return null;
  const minutes = Math.floor((now - inbound) / 60000);
  return minutes >= OVERDUE_AFTER_MINUTES ? minutes : null;
}

/** "25 min", "3 h", "2 d". */
export function formatWaiting(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / (60 * 24))} d`;
}
