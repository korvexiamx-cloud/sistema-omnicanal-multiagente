import { isPureGreeting } from "@/server/ai/greeting";
import { isAcknowledgmentOnly } from "@/server/ai/topic-answers";

/**
 * Red de seguridad contra silencios: cuándo se reintenta o se escala un mensaje del cliente que el agente
 * nunca contestó (el turno se perdió por un reinicio, un deploy o un fallo del proveedor).
 *
 * Módulo puro (sin BD, sin reloj): lo usa el barrido (`silence-sweeper.ts`) y las pruebas.
 */

/** Espera antes de considerar que un mensaje quedó sin respuesta (cubre el debounce y un turno normal). */
export const SILENCE_WAIT_MS = 90_000;
/** Pasado este tiempo ya no se resucita: el cliente seguramente se fue o lo atendió otra persona. */
export const SILENCE_MAX_AGE_MS = 30 * 60_000;
/** Cuánto se le da al reintento antes de escalar a una persona. */
export const SILENCE_RETRY_GRACE_MS = 90_000;

type SilenceDecision =
  /** Nada que hacer: ya se contestó, no aplica o es muy viejo. */
  | "skip"
  /** Todavía no toca (turno en curso, o el reintento aún corre). */
  | "wait"
  /** Volver a correr el turno una vez. */
  | "retry"
  /** El reintento tampoco contestó: avisar al cliente y pasar a una persona. */
  | "escalate";

export function silenceDecision(i: {
  now: number;
  lastInboundAt: number;
  lastOutboundAt: number | null;
  /** El último mensaje del cliente trae algo que contestar (texto o nota de voz transcrita). */
  lastInboundHasText: boolean;
  /**
   * El pipeline calla A PROPÓSITO ante ese mensaje (un saludo justo después de la bienvenida, un «gracias»): no es
   * un silencio por fallo y reintentarlo con `force` acababa en «problema técnico» + handoff.
   */
  lastInboundIntentionallyQuiet?: boolean;
  /** Hay un turno de esa conversación corriendo o por correr en este proceso. */
  busy: boolean;
  /** Reintentos ya hechos para ESE mensaje y cuándo fue el último (ms); null si ninguno. */
  attempts: number;
  lastAttemptAt: number | null;
}): SilenceDecision {
  if (i.lastOutboundAt !== null && i.lastOutboundAt >= i.lastInboundAt) return "skip";
  if (!i.lastInboundHasText) return "skip";
  if (i.lastInboundIntentionallyQuiet) return "skip";
  const age = i.now - i.lastInboundAt;
  if (age > SILENCE_MAX_AGE_MS) return "skip";
  if (age < SILENCE_WAIT_MS || i.busy) return "wait";
  if (i.attempts === 0) return "retry";
  if (i.lastAttemptAt !== null && i.now - i.lastAttemptAt < SILENCE_RETRY_GRACE_MS) return "wait";
  return "escalate";
}

/** ¿El mensaje es de los que el pipeline no contesta (saludo suelto o cortesía)? */
export function isIntentionallyQuietText(text: string | null | undefined): boolean {
  return isPureGreeting(text) || isAcknowledgmentOnly(text);
}
