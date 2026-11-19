import { asc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { ConversationDto } from "@/lib/types";
import { handoffReasonLabel } from "@/lib/handoff-reasons";
import { canSee, type Viewer } from "@/server/inbox/access";
import { getLastHumanReplies, serializeConversation } from "@/server/inbox/queries";
import { publish } from "@/server/events/bus";
import { sendProfessionalCard } from "@/server/team/card";

/**
 * Cola «Atiéndelo»: conversaciones que la IA entregó a una persona.
 *
 * Una conversación está en la cola mientras `conversation.handoff_at` no sea
 * NULL (la IA callada). Desde cuándo espera = `handoff_at`, que NO se mueve
 * cuando el cliente vuelve a escribir. Estado derivado:
 *  - «attending» (En atención): una persona la tomó (`handoff_taken_at`), ya
 *    contestó después del escalamiento, o el handoff es manual (alguien
 *    escribió desde el teléfono);
 *  - «waiting» (Esperando): ninguna de las anteriores.
 * Distinto de «Ayúdame» (`agent_consultation`): aquí se entrega el CHAT
 * completo, allá la IA solo pregunta un dato y sigue al frente.
 */

export type HandoffTab = "waiting" | "attending" | "all";
type HandoffState = "waiting" | "attending";

type HandoffItem = {
  conversation: ConversationDto;
  state: HandoffState;
  /** Desde cuándo espera (ISO): el `handoff_at` original. */
  waitingSince: string;
  reason: string | null;
  reasonLabel: string | null;
  /** Último mensaje del cliente. */
  lastClientMessage: string | null;
  takenAt: string | null;
};

const c = schema.conversation;

export async function listHandoffs(
  organizationId: string,
  tab: HandoffTab,
  viewer: Viewer
): Promise<{ items: HandoffItem[]; counts: { waiting: number; attending: number; overdue: number } }> {
  const attendingSql = sql<boolean>`(
    ${c.handoffReason} = 'manual_reply'
    or ${c.handoffTakenAt} is not null
    or exists (
      select 1 from message m
      where m.conversation_id = ${c.id} and m.direction = 'out'
        and m.origin in ('operator', 'manual') and m.created_at >= ${c.handoffAt}
    )
  )`;
  const lastClientSql = sql<string | null>`(
    select coalesce(m.text, m.type) from message m
    where m.conversation_id = ${c.id} and m.direction = 'in'
    order by m.created_at desc limit 1
  )`;

  const rows = await getDb()
    .select({
      conversation: c,
      contact: schema.contact,
      attending: attendingSql,
      lastClient: lastClientSql,
    })
    .from(c)
    .innerJoin(schema.contact, eq(schema.contact.id, c.contactId))
    .where(
      scoped(
        c.organizationId,
        organizationId,
        eq(c.isTest, false),
        sql`${c.handoffAt} is not null`,
        // Un contacto bloqueado no ocupa lugar en la cola de atención.
        sql`${schema.contact.blockedAt} is null`
      )
    )
    .orderBy(asc(c.handoffAt))
    .limit(300);

  const visible = rows.filter((r) => canSee(viewer, r.conversation));
  const replies = await getLastHumanReplies(visible.map((r) => r.conversation.id));
  const now = Date.now();
  const all: HandoffItem[] = visible.map((r) => ({
    conversation: serializeConversation(
      r.conversation,
      r.contact,
      r.lastClient,
      null,
      [],
      null,
      replies.get(r.conversation.id) ?? null
    ),
    state: r.attending ? "attending" : "waiting",
    waitingSince: r.conversation.handoffAt!.toISOString(),
    reason: r.conversation.handoffReason,
    reasonLabel: handoffReasonLabel(r.conversation.handoffReason),
    lastClientMessage: r.lastClient,
    takenAt: r.conversation.handoffTakenAt?.toISOString() ?? null,
  }));
  const waiting = all.filter((i) => i.state === "waiting");
  return {
    items: tab === "all" ? all : all.filter((i) => i.state === (tab === "waiting" ? "waiting" : "attending")),
    counts: {
      waiting: waiting.length,
      attending: all.length - waiting.length,
      overdue: waiting.filter((i) => now - Date.parse(i.waitingSince) > 10 * 60_000).length,
    },
  };
}

/** «Tomar»: asigna a quien lo pulsa y la pasa a «En atención». null si ya no está escalada. */
export async function takeHandoff(organizationId: string, id: string, userId: string) {
  const rows = await getDb()
    .update(c)
    .set({ assignedUserId: userId, handoffTakenAt: new Date(), updatedAt: new Date() })
    .where(scoped(c.organizationId, organizationId, eq(c.id, id), sql`${c.handoffAt} is not null`))
    .returning();
  if (rows[0]) {
    publishUpdate(organizationId, rows[0]);
    // Al tomar el chat, la tarjeta de quien lo toma (si el negocio la activó).
    await sendProfessionalCard({ organizationId, conversationId: id, userId, trigger: "handoff" });
  }
  return rows[0] ?? null;
}

/**
 * «Devolver a la IA»: saca la conversación de la cola y reactiva al agente,
 * con una nota opcional de contexto. UPDATE condicional: devolver dos veces
 * (o una que ya no estaba escalada) devuelve null.
 */
export async function returnHandoffToAi(organizationId: string, id: string, note: string | null) {
  const rows = await getDb()
    .update(c)
    .set({
      handoffAt: null,
      handoffReason: null,
      handoffTakenAt: null,
      aiEnabled: true,
      aiReturnNote: note?.trim() || null,
      updatedAt: new Date(),
    })
    .where(scoped(c.organizationId, organizationId, eq(c.id, id), sql`${c.handoffAt} is not null`))
    .returning();
  if (rows[0]) publishUpdate(organizationId, rows[0]);
  return rows[0] ?? null;
}

function publishUpdate(organizationId: string, row: typeof c.$inferSelect) {
  publish(organizationId, {
    type: "conversation.updated",
    data: {
      conversation: {
        id: row.id,
        assignedUserId: row.assignedUserId,
        assignedTeamId: row.assignedTeamId,
        handoffAt: row.handoffAt?.toISOString() ?? null,
        handoffReason: row.handoffReason,
      },
    },
  });
}

/** ¿El último mensaje es del cliente y nadie le ha contestado? (para que la IA retome al devolverla). */
export function clientIsWaiting(row: { lastInboundAt: Date | null; lastOutboundAt: Date | null }): boolean {
  if (!row.lastInboundAt) return false;
  return !row.lastOutboundAt || row.lastInboundAt.getTime() > row.lastOutboundAt.getTime();
}
