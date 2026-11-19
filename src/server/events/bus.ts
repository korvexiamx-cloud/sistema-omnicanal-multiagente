import { EventEmitter } from "node:events";

/**
 * Bus de eventos in-process por organización (contrato sse.md).
 * Publicar SIEMPRE después del commit de BD. Una instancia = un proceso,
 * así que un EventEmitter es suficiente (sin colas externas — Constitución II).
 */

type SseEvent =
  | { type: "message.new"; data: { conversationId: string; message: unknown } }
  /** Contenido de un mensaje ya insertado cambió (p.ej. transcripción de audio lista). */
  | { type: "message.updated"; data: { conversationId: string; message: unknown } }
  | {
      type: "message.status";
      data: {
        conversationId: string;
        messageId: string;
        status: string;
        /** Motivo del fallo, presente solo cuando status = "failed". */
        error?: string | null;
      };
    }
  | { type: "conversation.updated"; data: { conversation: unknown } }
  /** 015 — algo cambió en la agenda: la pantalla de Citas se refresca sola. */
  | { type: "booking.updated"; data: { bookingId: string } }
  /** 025 — un ticket se creó o cambió (la lista y el contador del menú se refrescan). */
  | { type: "ticket.updated"; data: { ticketId: string; created?: boolean } }
  /** Bandeja «Ayúdame»: se abrió, respondió o cerró una consulta del agente (solo id). */
  | { type: "consultation.updated"; data: { consultationId: string } }
  /** Chat «Soporte»: mensaje nuevo (del negocio o del operador). Solo el id; el texto se pide a la API. */
  | { type: "support.message"; data: { messageId: string } }
  /** Llegó un comentario nuevo en Facebook o Instagram. */
  | { type: "comment.new"; data: { commentId: string } }
  /**
   * Mensaje nuevo en el chat de un equipo. Solo ids a propósito: el canal SSE
   * es de toda la organización, así que el texto jamás viaja por aquí — el
   * cliente vuelve a pedirlo a la API, que sí verifica la pertenencia al equipo.
   */
  | { type: "team.message"; data: { teamId: string; messageId: string } }
  | {
      type: "lab.run";
      data: {
        runId: string;
        status: string;
        progress: { done: number; total: number };
        score?: number | null;
      };
    }
  /** Progreso de una campaña de mensajería masiva en curso. */
  | {
      type: "bulk.progress";
      data: {
        campaignId: string;
        status: "running" | "done" | "cancelled";
        total: number;
        sent: number;
        failed: number;
        skipped: number;
      };
    };

const globalForBus = globalThis as unknown as { __crmBus?: EventEmitter };

function getBus(): EventEmitter {
  if (!globalForBus.__crmBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(200);
    globalForBus.__crmBus = bus;
  }
  return globalForBus.__crmBus;
}

export function publish(organizationId: string, event: SseEvent): void {
  getBus().emit(`org:${organizationId}`, event);
}

export function subscribe(
  organizationId: string,
  listener: (event: SseEvent) => void
): () => void {
  const bus = getBus();
  const channel = `org:${organizationId}`;
  bus.on(channel, listener);
  return () => bus.off(channel, listener);
}
