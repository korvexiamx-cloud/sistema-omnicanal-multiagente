import { and, asc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { maybeSendAiReply } from "@/server/comments/ai-reply";
import { createThrottle } from "@/lib/out-of-range";
import { notifyCommentsPending } from "@/server/notify/events";

/**
 * Revisión periódica de comentarios sin responder (lo que el barrido de silencios hace con los mensajes). Un comentario
 * que llegó cuando la respuesta automática falló —proveedor caído, un deploy a medias, el agente apagado— se quedaba
 * «Nuevo» sin que nadie lo notara. Cada 10 minutos se buscan los de las últimas 72 h que siguen sin respuesta en los
 * negocios que tienen la respuesta pública encendida y se reintenta UNA vez cada uno. Sin cola externa (in-process).
 */

const SWEEP_INTERVAL_MS = 10 * 60_000;
/** Se espera un poco: la respuesta normal sale en el mismo webhook y no debe duplicarse. */
const MIN_AGE_MS = 10 * 60_000;
const MAX_AGE_MS = 72 * 60 * 60_000;
const BATCH = 30;

let started = false;
let sweeping = false;
/** Comentarios ya reintentados en esta ejecución (no se insiste una y otra vez con el mismo). */
const retried = new Set<string>();

export function startCommentReviewSweeper(): void {
  if (started) return;
  started = true;
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void runCommentReviewSweep()
      .catch((err) => console.error("[comentarios] revisión falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

/** Devuelve cuántos comentarios se reintentaron. */
async function runCommentReviewSweep(now: number = Date.now()): Promise<number> {
  const c = schema.comment;
  const rows = await getDb()
    .select({ comment: c })
    .from(c)
    .innerJoin(schema.commentSettings, eq(schema.commentSettings.organizationId, c.organizationId))
    .where(
      and(
        eq(c.status, "new"),
        isNull(c.replyText),
        isNull(c.parentExternalId),
        lt(c.commentedAt, new Date(now - MIN_AGE_MS)),
        gt(c.commentedAt, new Date(now - MAX_AGE_MS)),
        inArray(schema.commentSettings.publicReplyMode, ["ia", "fijo"])
      )
    )
    .orderBy(asc(c.commentedAt))
    .limit(BATCH);

  let n = 0;
  for (const r of rows) {
    if (retried.has(r.comment.id)) continue;
    retried.add(r.comment.id);
    n++;
    await maybeSendAiReply(r.comment);
  }
  // El conjunto no crece sin tope: se vacía cuando es grande (a lo sumo se reintenta algo una vez más).
  if (retried.size > 5000) retried.clear();
  await warnPending(now).catch((err) => console.warn("[comentarios] aviso de pendientes falló:", err));
  return n;
}

/** Pasadas estas horas sin respuesta, un comentario cuenta como «pendiente» para el aviso al equipo. */
const PENDING_AFTER_MS = 3 * 60 * 60_000;
/** Como mucho un aviso cada 6 h por negocio. */
const throttleOrg = createThrottle(6 * 60 * 60_000);

/** Un resumen por negocio (no uno por comentario): cuántos siguen sin respuesta y cuánto lleva el más viejo. */
async function warnPending(now: number): Promise<void> {
  const c = schema.comment;
  const rows = await getDb()
    .select({
      organizationId: c.organizationId,
      n: sql<number>`count(*)::int`,
      oldest: sql<Date>`min(${c.commentedAt})`,
    })
    .from(c)
    .where(
      and(
        eq(c.status, "new"),
        isNull(c.replyText),
        isNull(c.parentExternalId),
        lt(c.commentedAt, new Date(now - PENDING_AFTER_MS)),
        gt(c.commentedAt, new Date(now - MAX_AGE_MS))
      )
    )
    .groupBy(c.organizationId)
    .limit(200);
  for (const r of rows) {
    if (!throttleOrg(r.organizationId, now)) continue;
    const hours = Math.max(1, Math.round((now - new Date(r.oldest).getTime()) / 3_600_000));
    await notifyCommentsPending(r.organizationId, { count: Number(r.n), oldestHours: hours });
  }
}
