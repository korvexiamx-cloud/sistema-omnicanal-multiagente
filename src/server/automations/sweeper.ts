import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { parseTrigger } from "@/lib/automation-flows";
import { resolveTarget, resumeRun, tryStartFlow } from "@/server/automations/engine";

/**
 * Barrido de los flujos que dependen del TIEMPO, cada minuto y en el propio servidor (sin cola externa):
 *  1. retoma las esperas que ya vencieron (la corrida vive en la base: un reinicio no la pierde);
 *  2. arranca los flujos «el cliente no contesta» (nosotros escribimos y pasaron N horas sin respuesta);
 *  3. de vez en cuando, borra el historial de más de 30 días.
 *
 * «No contesta» corre UNA vez por racha de silencio: si ya hubo una corrida de ese flujo después del último mensaje
 * del cliente, no vuelve a arrancar (si no, el propio mensaje del flujo reiniciaría el reloj y insistiría sin fin).
 * Solo mira chats cuyo último mensaje nuestro tiene menos de N + 72 h: al encender un flujo no se despierta a toda
 * la base de contactos antigua.
 */

const SWEEP_INTERVAL_MS = 60_000;
const HISTORY_DAYS = 30;
const PURGE_EVERY = 60;

let started = false;
let sweeping = false;
let ticks = 0;

export function startAutomationSweeper(): void {
  if (started) return;
  started = true;
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void runAutomationSweep()
      .catch((err) => console.error("[flujos] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function runAutomationSweep(now: number = Date.now()): Promise<void> {
  await resumeDueRuns(now);
  await startNoReplyFlows(now);
  ticks++;
  if (ticks % PURGE_EVERY === 0) await purgeOldRuns(now);
}

async function resumeDueRuns(now: number): Promise<void> {
  const due = await getDb()
    .select({ id: schema.automationRun.id })
    .from(schema.automationRun)
    .where(and(eq(schema.automationRun.status, "waiting"), lt(schema.automationRun.resumeAt, new Date(now))))
    .orderBy(asc(schema.automationRun.resumeAt))
    .limit(50);
  for (const r of due) {
    await resumeRun(r.id).catch((err) => console.error("[flujos] no se pudo retomar", r.id, err));
  }
}

async function startNoReplyFlows(now: number): Promise<void> {
  const db = getDb();
  const flows = await db
    .select({ flow: schema.automationFlow })
    .from(schema.automationFlow)
    .innerJoin(schema.organization, eq(schema.organization.id, schema.automationFlow.organizationId))
    .where(
      and(
        eq(schema.automationFlow.enabled, true),
        eq(schema.organization.status, "active"),
        sql`${schema.automationFlow.trigger}->>'type' = 'no_reply'`
      )
    );

  const c = schema.conversation;
  for (const { flow } of flows) {
    const trigger = parseTrigger(flow.trigger);
    if (!trigger || trigger.type !== "no_reply") continue;
    const hourMs = 3_600_000;
    const candidates = await db
      .select({ id: c.id, contactId: c.contactId })
      .from(c)
      .innerJoin(schema.contact, eq(schema.contact.id, c.contactId))
      .where(
        and(
          eq(c.organizationId, flow.organizationId),
          eq(c.isTest, false),
          isNull(schema.contact.blockedAt),
          isNull(c.followupsPausedAt),
          isNotNull(c.lastOutboundAt),
          lt(c.lastOutboundAt, new Date(now - trigger.hours * hourMs)),
          gt(c.lastOutboundAt, new Date(now - (trigger.hours + 72) * hourMs)),
          or(isNull(c.lastInboundAt), sql`${c.lastInboundAt} < ${c.lastOutboundAt}`),
          sql`not exists (
            select 1 from ${schema.automationRun} r
            where r.flow_id = ${flow.id}
              and r.conversation_id = ${c.id}
              and r.started_at > coalesce(${c.lastInboundAt}, 'epoch'::timestamp)
          )`
        )
      )
      .limit(100);

    for (const cand of candidates) {
      try {
        const target = await resolveTarget(flow.organizationId, { conversationId: cand.id });
        if (!target) continue;
        await tryStartFlow(flow, target, { event: "no_reply" });
      } catch (err) {
        console.error(`[flujos] "${flow.name}" falló con la conversación ${cand.id}:`, err);
      }
    }
  }
}

async function purgeOldRuns(now: number): Promise<void> {
  await getDb()
    .delete(schema.automationRun)
    .where(
      and(
        inArray(schema.automationRun.status, ["ok", "failed", "skipped"]),
        lt(schema.automationRun.finishedAt, new Date(now - HISTORY_DAYS * 24 * 3_600_000))
      )
    );
}
