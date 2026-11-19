"use client";

import { useEffect, useRef } from "react";

type EventHandlers = {
  onMessageNew?: (data: { conversationId: string; message: unknown }) => void;
  /** Se llama cuando el texto de un mensaje ya insertado cambió (transcripción de audio). */
  onMessageUpdated?: (data: { conversationId: string; message: unknown }) => void;
  onMessageStatus?: (data: {
    conversationId: string;
    messageId: string;
    status: string;
    /** Motivo, presente solo cuando status = "failed". */
    error?: string | null;
  }) => void;
  onConversationUpdated?: (data: { conversation: unknown }) => void;
  onLabRun?: (data: {
    runId: string;
    status: string;
    progress: { done: number; total: number };
    score?: number | null;
  }) => void;
  /** 015 — Algo cambió en la agenda (también cuando agenda la IA). */
  onBookingUpdated?: (data: { bookingId: string }) => void;
  /** Llegó un comentario nuevo de Facebook o Instagram. */
  onCommentNew?: (data: { commentId: string }) => void;
  /** Chat «Soporte»: llegó un mensaje (del negocio o del operador). */
  onSupportMessage?: (data: { messageId: string }) => void;
  /** Mensaje nuevo en el chat de un equipo (solo ids; el texto se pide a la API). */
  onTeamMessage?: (data: { teamId: string; messageId: string }) => void;
  /** Progreso de una campaña de mensajería masiva en curso. */
  onBulkProgress?: (data: {
    campaignId: string;
    status: "running" | "done" | "cancelled";
    total: number;
    sent: number;
    failed: number;
    skipped: number;
  }) => void;
  /** Bandeja «Ayúdame»: cambió una consulta del agente. */
  onConsultationUpdated?: (data: { consultationId: string }) => void;
  /** 025 — Un ticket se creó o cambió (también cuando lo registra el agente de IA). */
  onTicketUpdated?: (data: { ticketId: string; created?: boolean }) => void;
  /** Se llama tras RECONECTAR (no en la conexión inicial): catch-up con refetch. */
  onReconnect?: () => void;
};

/** Tipos de evento del servidor → manejador del consumidor. */
const EVENT_MAP: [string, keyof EventHandlers][] = [
  ["message.new", "onMessageNew"],
  ["message.updated", "onMessageUpdated"],
  ["message.status", "onMessageStatus"],
  ["conversation.updated", "onConversationUpdated"],
  ["lab.run", "onLabRun"],
  ["booking.updated", "onBookingUpdated"],
  ["comment.new", "onCommentNew"],
  ["team.message", "onTeamMessage"],
  ["support.message", "onSupportMessage"],
  ["consultation.updated", "onConsultationUpdated"],
  ["ticket.updated", "onTicketUpdated"],
  ["bulk.progress", "onBulkProgress"],
];

/**
 * UNA sola conexión SSE por pestaña, compartida por todos los consumidores
 * (menú + la pantalla abierta + chat…). Antes cada `useEvents` abría su propio
 * `EventSource`: el menú y cada pantalla sumaban conexiones (el navegador limita
 * ~6 por origen en HTTP/1.1, y cada una cuesta una sesión, una consulta de
 * membresía y un heartbeat en el servidor). Se cuenta por referencias: se abre al
 * primer consumidor y se cierra cuando el último se desmonta.
 */
let source: EventSource | null = null;
let hadError = false;
const consumers = new Set<{ current: EventHandlers }>();

let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelayMs = 2_000;

function scheduleReconnect() {
  if (retryTimer || consumers.size === 0) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (consumers.size > 0) ensureSource();
  }, retryDelayMs);
  retryDelayMs = Math.min(retryDelayMs * 2, 30_000);
}

function ensureSource() {
  if (source) return;
  const es = new EventSource("/api/events");
  source = es;
  for (const [type, key] of EVENT_MAP) {
    es.addEventListener(type, (ev) => {
      let data: unknown;
      try {
        data = JSON.parse((ev as MessageEvent).data);
      } catch {
        return; // evento malformado: ignorar
      }
      for (const c of consumers) (c.current[key] as ((d: unknown) => void) | undefined)?.(data);
    });
  }
  es.onerror = () => {
    hadError = true;
    // Ante un 502/401 (p. ej. tras un redespliegue) el navegador CIERRA la conexión y no vuelve a intentarlo:
    // sin esto la bandeja dejaba de actualizarse hasta recargar la página.
    if (es.readyState === EventSource.CLOSED && source === es) {
      es.close();
      source = null;
      scheduleReconnect();
    }
  };
  es.onopen = () => {
    retryDelayMs = 2_000;
    if (hadError) {
      hadError = false;
      for (const c of consumers) c.current.onReconnect?.();
    }
  };
}

/**
 * Suscripción SSE de la bandeja (contrato sse.md). EventSource reconecta
 * solo; el servidor no garantiza replay, así que al reconectar el consumidor
 * debe refetch con `since=` (onReconnect).
 */
export function useEvents(handlers: EventHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    consumers.add(handlersRef);
    ensureSource();
    return () => {
      consumers.delete(handlersRef);
      if (consumers.size === 0) {
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        retryDelayMs = 2_000;
        source?.close();
        source = null;
        hadError = false;
      }
    };
  }, []);
}
