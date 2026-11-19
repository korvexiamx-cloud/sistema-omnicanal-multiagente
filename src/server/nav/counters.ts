import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { Access } from "@/lib/permissions";
import { agendaEnabled } from "@/server/agenda/flag";
import { commentsAvailable } from "@/server/comments/access";
import { countConsultations } from "@/server/consultations/service";
import { getViewer } from "@/server/inbox/access";
import { taskSummary } from "@/server/tasks/service";
import { listRooms } from "@/server/team-chat/service";
import { ticketCounts } from "@/server/tickets/service";
import { unreadForClient } from "@/server/support/service";

/**
 * Todos los contadores del menú en UNA petición. Antes el menú hacía 7 llamadas
 * al montar y —peor— pedía la lista COMPLETA de conversaciones (`/api/conversations`,
 * con 4 subconsultas por fila) en cada mensaje entrante solo para sumar los no
 * leídos. Aquí cada contador es una consulta agregada, en paralelo, y solo se
 * calcula lo que el rol puede ver.
 */

type NavCounters = {
  unread: number;
  /** Conversaciones esperando a una persona (parpadeo de la Bandeja). */
  handoffs: number;
  newComments: number;
  teamUnread: number;
  teamMentions: number;
  askOpen: number;
  askPending: number;
  waiting: number;
  waitingOverdue: number;
  ticketsMine: number;
  ticketsUnassigned: number;
  tasksOverdue: number;
  /** Citas que están pasando ahora mismo (solo si el negocio encendió el LED de citas; si no, 0). */
  citasEnCurso: number;
  /** Citas ya terminadas que nadie ha resuelto, de los últimos 14 días (ídem). */
  citasPorResolver: number;
  /** 1 si el negocio encendió el LED de citas (el menú solo se refresca por minuto si es 1). */
  citasLed: number;
  /** Respuestas de «Soporte» que el negocio aún no ha visto. */
  supportUnread: number;
};

const ZERO: NavCounters = {
  unread: 0,
  handoffs: 0,
  newComments: 0,
  teamUnread: 0,
  teamMentions: 0,
  askOpen: 0,
  askPending: 0,
  waiting: 0,
  waitingOverdue: 0,
  ticketsMine: 0,
  ticketsUnassigned: 0,
  tasksOverdue: 0,
  citasEnCurso: 0,
  citasPorResolver: 0,
  citasLed: 0,
  supportUnread: 0,
};

const c = schema.conversation;
const b = schema.booking;

/**
 * El id de la conversación, CALIFICADO. En una consulta de una sola tabla, drizzle pinta `${c.id}` dentro de un `sql`
 * como `"id"` a secas, y dentro de una subconsulta sobre `message m` eso se resuelve a `m.id`: la condición
 * `m.conversation_id = m.id` nunca se cumple y los contadores «esperando a una persona» salían de más.
 */
const CONV_ID = sql.raw('"conversation"."id"');

/** Misma regla que `canSee` (inbox/access.ts), pero como condición SQL. */
function visibleSql(viewer: { restricted: boolean; userId: string; teamIds: string[] }) {
  if (!viewer.restricted) return undefined;
  const teams = viewer.teamIds.length > 0 ? inArray(c.assignedTeamId, viewer.teamIds) : sql`false`;
  return sql`(${c.assignedUserId} = ${viewer.userId} or (${c.assignedUserId} is null and (${c.assignedTeamId} is null or ${teams})))`;
}

export async function getNavCounters(
  session: { organizationId: string; userId: string; role: string },
  access: Access
): Promise<NavCounters> {
  const org = session.organizationId;
  const has = (p: string) => access.pages.has(p as never);
  const viewer = has("inbox") || has("atiendelo") ? await getViewer(session) : null;
  const db = getDb();

  const [conv, handoff, comments, rooms, ask, tickets, tasks, citas, citasLed, support] = await Promise.all([
    // Bandeja: no leídos y chats esperando a una persona.
    has("inbox") && viewer
      ? db
          .select({
            unread: sql<number>`coalesce(sum(${c.unreadCount}), 0)::int`,
            awaiting: sql<number>`count(*) filter (where ${c.handoffAt} is not null and (
              coalesce((select max(m.created_at) from message m where m.conversation_id = ${CONV_ID} and m.direction = 'out' and m.sent_by_user_id is not null), 'epoch'::timestamp) < ${c.handoffAt}
              or ${c.lastInboundAt} > (select max(m.created_at) from message m where m.conversation_id = ${CONV_ID} and m.direction = 'out' and m.sent_by_user_id is not null)
            ))::int`,
          })
          .from(c)
          .where(scoped(c.organizationId, org, eq(c.isTest, false), visibleSql(viewer)))
      : null,
    // Atiéndelo: esperando (sin que nadie la haya tomado ni contestado) y cuántos pasan de 10 min.
    has("atiendelo") && viewer
      ? db
          .select({
            waiting: sql<number>`count(*)::int`,
            overdue: sql<number>`count(*) filter (where ${c.handoffAt} < now() - interval '10 minutes')::int`,
          })
          .from(c)
          .where(
            scoped(
              c.organizationId,
              org,
              eq(c.isTest, false),
              visibleSql(viewer),
              sql`${c.handoffAt} is not null`,
              sql`not (
                ${c.handoffReason} = 'manual_reply'
                or ${c.handoffTakenAt} is not null
                or exists (select 1 from message m where m.conversation_id = ${CONV_ID} and m.direction = 'out' and m.origin in ('operator', 'manual') and m.created_at >= ${c.handoffAt})
              )`
            )
          )
      : null,
    has("comments") && (await commentsAvailable(org))
      ? db
          .select({ n: sql<number>`count(*)::int` })
          .from(schema.comment)
          .where(and(eq(schema.comment.organizationId, org), eq(schema.comment.status, "new")))
      : null,
    has("team-chat") ? listRooms(org, session.userId) : null,
    has("ayudame") ? countConsultations(org) : null,
    has("tickets") ? ticketCounts(org, session.userId) : null,
    has("tasks") ? taskSummary(org, session.userId) : null,
    // Citas: una sola consulta agregada, y SOLO si el negocio encendió el LED (el `exists` deja el conteo en 0 si no).
    has("bookings") && agendaEnabled()
      ? db
          .select({
            live: sql<number>`count(*) filter (where ${b.scheduledAt} <= now() and ${b.scheduledAt} + (${b.durationMinutes} * interval '1 minute') > now())::int`,
            pending: sql<number>`count(*) filter (where ${b.scheduledAt} + (${b.durationMinutes} * interval '1 minute') <= now() and ${b.scheduledAt} + (${b.durationMinutes} * interval '1 minute') >= now() - interval '14 days')::int`,
          })
          .from(b)
          .where(
            scoped(
              b.organizationId,
              org,
              eq(b.kind, "session"),
              eq(b.status, "agendada"),
              eq(b.isTest, false),
              sql`exists (select 1 from calendar_settings cs where cs.organization_id = ${org} and cs.attention_led_enabled)`
            )
          )
      : null,
    has("bookings") && agendaEnabled()
      ? db
          .select({ on: schema.calendarSettings.attentionLedEnabled })
          .from(schema.calendarSettings)
          .where(scoped(schema.calendarSettings.organizationId, org))
          .limit(1)
      : null,
    // Chat «Soporte»: lo ve toda la gente del negocio, sin página de permisos.
    unreadForClient(org).catch(() => 0),
  ]);

  return {
    ...ZERO,
    unread: conv?.[0]?.unread ?? 0,
    handoffs: conv?.[0]?.awaiting ?? 0,
    waiting: handoff?.[0]?.waiting ?? 0,
    waitingOverdue: handoff?.[0]?.overdue ?? 0,
    newComments: comments?.[0]?.n ?? 0,
    teamUnread: rooms?.unread ?? 0,
    teamMentions: rooms?.mentions ?? 0,
    askOpen: ask?.open ?? 0,
    askPending: ask?.pending ?? 0,
    ticketsMine: tickets?.mine ?? 0,
    ticketsUnassigned: tickets?.unassigned ?? 0,
    tasksOverdue: tasks?.overdueMine ?? 0,
    citasEnCurso: citas?.[0]?.live ?? 0,
    citasPorResolver: citas?.[0]?.pending ?? 0,
    citasLed: citasLed?.[0]?.on ? 1 : 0,
    supportUnread: support ?? 0,
  };
}
