import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { startFollowupSweeper } from "@/server/ai/followups";
import { startSilenceSweeper } from "@/server/ai/silence-sweeper";
import { startReminderSweeper } from "@/server/agenda/reminders";
import { startGcalSweeper } from "@/server/agenda/gcal/sweeper";
import { startEmailPoller } from "@/server/email/poller";
import { startPublicationSweeper } from "@/server/publications/service";
import { startPrioritySweeper } from "@/server/leads/priority-sweeper";
import { startCommentReviewSweeper } from "@/server/comments/review-sweeper";
import { startAutomationSweeper } from "@/server/automations/sweeper";
import { startHandoffPendingSweeper } from "@/server/handoffs/pending-sweeper";

/**
 * Limpieza al arranque (FR-034): corridas del Laboratorio que quedaron
 * "running" tras un reinicio → fallidas. Solo corre en el runtime Node.
 */
export async function cleanupOrphanRuns(): Promise<void> {
  try {
    const db = getDb();
    const updated = await db
      .update(schema.agentTestRun)
      .set({
        status: "failed",
        error: "Interrumpida por un reinicio del servidor",
        finishedAt: new Date(),
      })
      .where(eq(schema.agentTestRun.status, "running"))
      .returning({ id: schema.agentTestRun.id });
    if (updated.length > 0) {
      console.log(
        `[boot] ${updated.length} corrida(s) del Laboratorio huérfana(s) marcada(s) como fallida(s)`
      );
    }
  } catch (err) {
    // La BD puede no estar lista aún (migraciones corren antes del server).
    console.error("[boot] limpieza de corridas huérfanas falló:", err);
  }

  // Retargeting y seguimiento por inactividad (Ajustes del agente →
  // Automatización): barrido periódico in-process, arranca una sola vez.
  startFollowupSweeper();

  // Red de seguridad: mensajes del cliente que el agente no contestó (reinicio, fallo del proveedor…).
  startSilenceSweeper();

  // Recordatorios automáticos de cita (Ajustes → Agenda): mismo patrón.
  startReminderSweeper();

  // Google Calendar por persona/ubicación: trae lo ocupado cada 5 min (no hace nada sin credenciales de la app).
  startGcalSweeper();

  // Correo (IMAP): lee la bandeja de entrada de cada casilla conectada cada minuto.
  startEmailPoller();

  // Publicaciones programadas (Comunicación → Publicaciones): las saca cuando les toca.
  startPublicationSweeper();

  // Prioridad automática de los tratos: se recalcula cada pocos minutos (depende del tiempo).
  startPrioritySweeper();

  // Comentarios de Facebook/Instagram sin responder: reintenta la respuesta automática una vez (cada 10 min).
  startCommentReviewSweeper();

  // Flujos de Automatizaciones: retoma las esperas vencidas y arranca «el cliente no contesta» (cada minuto).
  startAutomationSweeper();

  // Chats entregados a una persona que siguen sin atenderse: un resumen por negocio (opt-in, cada 10 min).
  startHandoffPendingSweeper();
}
