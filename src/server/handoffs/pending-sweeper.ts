import { and, eq, gt, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { createThrottle } from "@/lib/out-of-range";
import { notifyHandoffPending } from "@/server/notify/events";

/**
 * Recordatorio de chats entregados a una persona que siguen sin atenderse. El aviso inmediato («Un cliente necesita
 * ayuda», `handoff`) sale una sola vez: si nadie lo ve, el cliente se queda esperando sin que el negocio lo note.
 * Cada 10 minutos se buscan las conversaciones con handoff cuyo último mensaje del cliente lleva horas sin respuesta
 * de una persona y se manda UN resumen por negocio (no uno por chat). El aviso es opt-in (`handoff_pending`): un
 * negocio que no lo enciende no recibe nada, y el barrido no escribe en ninguna tabla. Mismo patrón que los demás
 * barridos: in-process, sin cola externa.
 */

const SWEEP_INTERVAL_MS = 10 * 60_000;
/** Pasadas estas horas sin respuesta humana, el chat cuenta como «desatendido». */
const PENDING_AFTER_MS = 3 * 60 * 60_000;
/** Más viejo que esto ya no es un lead vivo: no se avisa. */
const MAX_AGE_MS = 72 * 60 * 60_000;
/** Como mucho un aviso cada 6 h por negocio. */
const throttleOrg = createThrottle(6 * 60 * 60_000);

let started = false;
let sweeping = false;

export function startHandoffPendingSweeper(): void {
  if (started) return;
  started = true;
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void runHandoffPendingSweep()
      .catch((err) => console.error("[handoff-pendiente] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

/** Devuelve a cuántos negocios se les avisó. */
async function runHandoffPendingSweep(now: number = Date.now()): Promise<number> {
  const c = schema.conversation;
  const rows = await getDb()
    .select({
      organizationId: c.organizationId,
      n: sql<number>`count(*)::int`,
      oldest: sql<Date>`min(${c.lastInboundAt})`,
    })
    .from(c)
    .innerJoin(schema.organization, eq(schema.organization.id, c.organizationId))
    .where(
      and(
        eq(c.isTest, false),
        isNotNull(c.handoffAt),
        isNotNull(c.lastInboundAt),
        lt(c.lastInboundAt, new Date(now - PENDING_AFTER_MS)),
        gt(c.lastInboundAt, new Date(now - MAX_AGE_MS)),
        // Sin respuesta de una persona después del último mensaje del cliente.
        or(isNull(c.lastOutboundAt), sql`${c.lastOutboundAt} < ${c.lastInboundAt}`),
        eq(schema.organization.status, "active")
      )
    )
    .groupBy(c.organizationId)
    .limit(200);

  let n = 0;
  for (const r of rows) {
    if (!throttleOrg(r.organizationId, now)) continue;
    const hours = Math.max(1, Math.round((now - new Date(r.oldest).getTime()) / 3_600_000));
    await notifyHandoffPending(r.organizationId, { count: Number(r.n), oldestHours: hours });
    n++;
  }
  return n;
}
