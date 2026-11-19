import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { agentIdForChannelSql } from "@/server/agents/resolve";
import { getDb, schema } from "@/lib/db";
import { isAiConfiguredForOrg } from "@/lib/ai";
import { getOrganizationServiceStatus } from "@/server/admin/clients";
import { escalateUnanswered, isAgentTurnBusy, scheduleForcedTurn } from "@/server/ai/pipeline";
import { SILENCE_MAX_AGE_MS, SILENCE_WAIT_MS, isIntentionallyQuietText, silenceDecision } from "@/server/ai/silence-policy";

/**
 * Red de seguridad contra silencios. El turno del agente se programa con un temporizador EN MEMORIA: si el
 * servidor se reinicia (un deploy), el proveedor falla a medias o el turno se pierde por cualquier causa, el
 * mensaje del cliente se quedaba sin respuesta y sin rastro. Cada minuto se buscan los mensajes que el agente
 * debía contestar y no contestó: se reintenta UNA vez y, si tampoco sale, se le avisa al cliente y se pasa a
 * una persona (con la alerta al dueño de siempre). La regla vive en `silence-policy.ts`.
 *
 * Mismo patrón que los demás barridos: in-process, sin cola externa.
 */

const SWEEP_INTERVAL_MS = 60_000;

let sweeping = false;
let started = false;

/** Por conversación: a qué mensaje del cliente corresponde el intento y cuándo se hizo. */
const attemptsByConversation = new Map<string, { inboundAt: number; attempts: number; lastAttemptAt: number }>();

export function startSilenceSweeper(): void {
  if (started) return;
  started = true;
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void runSilenceSweep()
      .catch((err) => console.error("[silencios] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function runSilenceSweep(now: number = Date.now()): Promise<void> {
  const db = getDb();
  const c = schema.conversation;
  const candidates = await db
    .select({
      id: c.id,
      organizationId: c.organizationId,
      lastInboundAt: c.lastInboundAt,
      lastOutboundAt: c.lastOutboundAt,
    })
    .from(c)
    .innerJoin(schema.contact, eq(schema.contact.id, c.contactId))
    .innerJoin(schema.agentProfile, eq(schema.agentProfile.id, agentIdForChannelSql(c.organizationId, c.channel)))
    .innerJoin(schema.organization, eq(schema.organization.id, c.organizationId))
    .where(
      and(
        eq(c.isTest, false),
        eq(c.aiEnabled, true),
        isNull(c.handoffAt),
        // Correo: no hay ventana ni urgencia, y un «gracias» no pide respuesta.
        sql`${c.channel} <> 'email'`,
        isNull(schema.contact.blockedAt),
        eq(schema.agentProfile.enabled, true),
        // Si el negocio permite que el agente a veces no conteste (`neverSilent` apagado), el silencio es legítimo.
        eq(schema.agentProfile.neverSilent, true),
        // Canal con la IA apagada: ahí contesta una persona, no hay nada que rescatar.
        sql`not (${schema.agentProfile.aiDisabledChannels} @> to_jsonb(${c.channel}::text))`,
        eq(schema.organization.status, "active"),
        lt(c.lastInboundAt, new Date(now - SILENCE_WAIT_MS)),
        gt(c.lastInboundAt, new Date(now - SILENCE_MAX_AGE_MS)),
        or(isNull(c.lastOutboundAt), sql`${c.lastOutboundAt} < ${c.lastInboundAt}`)
      )
    )
    .limit(50);

  for (const cand of candidates) {
    if (!cand.lastInboundAt) continue;
    const inboundAt = cand.lastInboundAt.getTime();

    // ¿El último mensaje del cliente trae algo que contestar? (una imagen sola puede no pedir respuesta)
    const last = await db
      .select({ text: schema.message.text })
      .from(schema.message)
      .where(and(eq(schema.message.conversationId, cand.id), eq(schema.message.direction, "in")))
      .orderBy(desc(schema.message.createdAt))
      .limit(1)
      .then((r) => r[0]);

    const prev = attemptsByConversation.get(cand.id);
    const sameMessage = prev?.inboundAt === inboundAt;
    const decision = silenceDecision({
      now,
      lastInboundAt: inboundAt,
      lastOutboundAt: cand.lastOutboundAt ? cand.lastOutboundAt.getTime() : null,
      lastInboundHasText: Boolean(last?.text?.trim()),
      lastInboundIntentionallyQuiet: cand.lastOutboundAt !== null && isIntentionallyQuietText(last?.text),
      busy: isAgentTurnBusy(cand.id),
      attempts: sameMessage ? prev!.attempts : 0,
      lastAttemptAt: sameMessage ? prev!.lastAttemptAt : null,
    });

    if (decision === "retry" || decision === "escalate") {
      // Sin proveedor de IA o con el servicio pausado (falta de pago, sin plan) el agente calla A PROPOSITO.
      if (!(await isAiConfiguredForOrg(cand.organizationId))) continue;
      const service = await getOrganizationServiceStatus(cand.organizationId);
      if (service?.status === "suspended" || service?.planLocked) continue;
    }

    if (decision === "retry") {
      console.warn(`[silencios] ${cand.id}: mensaje sin responder, se reintenta el turno`);
      attemptsByConversation.set(cand.id, { inboundAt, attempts: 1, lastAttemptAt: now });
      // Por la cola de turnos de la conversación (no suelto): si llega un mensaje mientras corre, no se encimen dos turnos.
      scheduleForcedTurn(cand.id);
    } else if (decision === "escalate") {
      console.warn(`[silencios] ${cand.id}: el reintento tampoco contestó, se escala a una persona`);
      attemptsByConversation.delete(cand.id);
      await escalateUnanswered(cand.id).catch((err) =>
        console.error(`[silencios] no se pudo escalar ${cand.id}:`, err)
      );
    }
  }

  // Sin acumular: se olvidan los intentos de conversaciones que ya no están en juego.
  if (attemptsByConversation.size > 2000) {
    for (const [id, a] of attemptsByConversation) {
      if (now - a.lastAttemptAt > SILENCE_MAX_AGE_MS) attemptsByConversation.delete(id);
    }
  }
}
