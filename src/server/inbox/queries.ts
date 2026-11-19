import { contactPhotoUrl } from "@/lib/contact-photo";
import { toBlockInfo } from "@/server/contacts/block";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, max, min, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isWindowOpen, windowRemainingMs, WINDOW_MS } from "@/server/inbox/window";
import { OVERDUE_AFTER_MINUTES } from "@/lib/inbox-sla";
import { digitsOnly, normalizeText } from "@/lib/search";
import type { Channel } from "@/lib/channels";
import type { ConversationDto } from "@/lib/types";
import type { TagLite } from "@/lib/tags";
import { canSee, type Viewer } from "@/server/inbox/access";
import { MAIL_PREFIX } from "@/server/inbox/identity";
import { isAwaitingHuman } from "@/lib/conversation-attention";

/**
 * Último mensaje que escribió una PERSONA (no la IA) en cada conversación: se
 * guarda `sentByUserId` solo cuando lo manda alguien desde el CRM.
 */
export async function getLastHumanReplies(conversationIds: string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (conversationIds.length === 0) return out;
  const rows = await getDb()
    .select({ conversationId: schema.message.conversationId, at: max(schema.message.createdAt) })
    .from(schema.message)
    .where(
      and(
        inArray(schema.message.conversationId, conversationIds),
        eq(schema.message.direction, "out"),
        isNotNull(schema.message.sentByUserId)
      )
    )
    .groupBy(schema.message.conversationId);
  for (const r of rows) if (r.at) out.set(r.conversationId, r.at);
  return out;
}

/** Próxima cita agendada de UN contacto (null = no tiene): misma regla que usa `followups.ts` para no insistirle. */
export async function getNextBookingAt(organizationId: string, contactId: string): Promise<Date | null> {
  const rows = await getDb()
    .select({ at: min(schema.booking.scheduledAt) })
    .from(schema.booking)
    .where(
      and(
        eq(schema.booking.organizationId, organizationId),
        eq(schema.booking.contactId, contactId),
        eq(schema.booking.kind, "session"),
        eq(schema.booking.status, "agendada"),
        gt(schema.booking.scheduledAt, new Date())
      )
    );
  return rows[0]?.at ?? null;
}

/** Columnas de una fila de la bandeja (conversación + contacto + subconsultas de lista). */
function conversationRowFields() {
  const previewSql = sql<string | null>`(
    select coalesce(m.text, m.type)
    from message m
    where m.conversation_id = ${schema.conversation.id}
    order by m.created_at desc
    limit 1
  )`;
  const stageSql = sql<string | null>`(
    select s.name from lead l
    join pipeline_stage s on s.id = l.stage_id
    where l.contact_id = ${schema.contact.id}
    limit 1
  )`;

  const leadSql = sql<{ amountCents: number | null; currency: string | null; priority: "alta" | "media" | "baja" | null } | null>`(
    select json_build_object('amountCents', l.amount_cents, 'currency', l.currency, 'priority', l.priority)
    from lead l
    where l.contact_id = ${schema.contact.id}
    limit 1
  )`;

  const tagsSql = sql<TagLite[]>`coalesce((
    select json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) order by lower(t.name))
    from contact_tag ct
    join tag t on t.id = ct.tag_id
    where ct.contact_id = ${schema.contact.id}
  ), '[]'::json)`;
  // Próxima cita agendada del contacto: con una, el sistema no le manda seguimientos (ver `followups.ts`).
  const nextBookingSql = sql<Date | string | null>`(
    select min(b.scheduled_at) from booking b
    where b.contact_id = ${schema.contact.id}
      and b.kind = 'session'
      and b.status = 'agendada'
      and b.scheduled_at > now()
  )`;
  return {
    conversation: schema.conversation,
    contact: schema.contact,
    nextBookingAt: nextBookingSql,
    preview: previewSql,
    stageName: stageSql,
    lead: leadSql,
    tags: tagsSql,
  };
}

export async function listConversations(
  organizationId: string,
  since?: Date,
  viewer?: Viewer
): Promise<ConversationDto[]> {
  const db = getDb();
  const rows = await db
    .select(conversationRowFields())
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.isTest, false),
        since ? gt(schema.conversation.updatedAt, since) : undefined
      )
    )
    .orderBy(desc(sql`coalesce(${schema.conversation.lastMessageAt}, ${schema.conversation.createdAt})`));

  const visible = rows.filter((r) => !viewer || canSee(viewer, r.conversation));
  // Solo las que tienen atención humana necesitan saber quién les contestó.
  const replies = await getLastHumanReplies(
    visible.filter((r) => r.conversation.handoffAt).map((r) => r.conversation.id)
  );
  return visible.map((r) =>
    serializeConversation(
      r.conversation,
      r.contact,
      r.preview,
      r.stageName,
      r.tags,
      r.lead,
      replies.get(r.conversation.id) ?? null,
      r.nextBookingAt
    )
  );
}

export type InboxFilter = "all" | "unread" | "mine" | "unassigned" | "overdue" | "window" | "ad" | "blocked";

type InboxPageParams = {
  limit: number;
  offset: number;
  filter: InboxFilter;
  inbox: Channel | "all";
  q: string;
  stage: string;
  tag: string;
};

type InboxCounts = {
  all: number;
  unread: number;
  mine: number;
  unassigned: number;
  overdue: number;
  window: number;
  /** Conversaciones con la ventana gratis de 72 h de un anuncio todavia abierta. */
  ad: number;
  blocked: number;
  perChannel: Partial<Record<Channel, number>>;
};

const ACCENTS_FROM = "áéíóúüñàèìòùâêîôûäëïöçÁÉÍÓÚÜÑ";
const ACCENTS_TO = "aeiouunaeiouaeiouaeiocAEIOUUN";

/** Quién puede ver qué (misma regla que `canSee`, pero dentro del WHERE). */
function visibleToViewer(viewer: Viewer | undefined): SQL | undefined {
  if (!viewer?.restricted) return undefined;
  const c = schema.conversation;
  const teamOk =
    viewer.teamIds.length > 0
      ? or(isNull(c.assignedTeamId), inArray(c.assignedTeamId, viewer.teamIds))
      : isNull(c.assignedTeamId);
  return or(eq(c.assignedUserId, viewer.userId), and(isNull(c.assignedUserId), teamOk));
}

/** Búsqueda por nombre/teléfono, igual que `matchesQuery` pero en SQL (sin acentos, teléfono por dígitos). */
function searchCondition(q: string): SQL | undefined {
  const text = normalizeText(q.trim());
  if (!text) return undefined;
  const like = `%${text.replace(/[\\%_]/g, (ch) => "\\" + ch)}%`;
  const byName = sql`translate(lower(${schema.contact.name}), ${ACCENTS_FROM}, ${ACCENTS_TO}) like ${like}`;
  const digits = digitsOnly(q);
  if (digits.length < 3) return byName;
  return or(
    byName,
    sql`regexp_replace(coalesce(${schema.contact.phone}, ''), '\\D', '', 'g') like ${`%${digits}%`}`
  );
}

/**
 * «Sin respuesta»: necesita a una persona y el cliente lleva más de 15 min sin recibirla (ver lib/inbox-sla).
 * Con atención humana cuenta solo lo que escribió una PERSONA: el aviso que manda la IA al escalar
 * («un asesor te ayudará») no cierra la espera. Con la IA apagada, cualquier salida cuenta.
 */
function overdueCondition(now: number): SQL {
  const c = schema.conversation;
  const humanRepliedSince = sql`exists (
    select 1 from message m
    where m.conversation_id = ${c.id}
      and m.direction = 'out'
      and m.sent_by_user_id is not null
      and m.created_at >= ${c.lastInboundAt}
  )`;
  return and(
    isNotNull(c.lastInboundAt),
    lt(c.lastInboundAt, new Date(now - OVERDUE_AFTER_MINUTES * 60_000)),
    or(
      and(isNotNull(c.handoffAt), sql`not ${humanRepliedSince}`),
      and(eq(c.aiEnabled, false), or(isNull(c.lastOutboundAt), lt(c.lastOutboundAt, c.lastInboundAt)))
    )
  )!;
}

/** En ventana de 24 h (Telegram y Correo no tienen ventana: siempre cuentan). */
/** La conversacion vino de un anuncio y su ventana gratis de 72 h sigue abierta. */
function adWindowCondition(now: number): SQL {
  return gt(schema.conversation.adWindowUntil, new Date(now));
}

function windowCondition(now: number): SQL {
  const c = schema.conversation;
  return or(inArray(c.channel, ["telegram", "email", "webchat"]), gt(c.lastInboundAt, new Date(now - WINDOW_MS)))!;
}

/**
 * Bandeja paginada: filtros, búsqueda y permisos se resuelven en SQL, y los
 * contadores salen de UNA consulta agregada (no del arreglo cargado).
 * `focus` devuelve solo esa conversación, sin filtros (enlaces directos).
 */
export async function listConversationsPage(
  organizationId: string,
  viewer: Viewer | undefined,
  p: InboxPageParams,
  focus?: { conversationId?: string; contactId?: string }
) {
  const db = getDb();
  const c = schema.conversation;
  const ct = schema.contact;
  const now = Date.now();
  const visible = visibleToViewer(viewer);

  const serialize = (
    rows: Awaited<ReturnType<typeof selectRows>>,
    replies: Map<string, Date>
  ) =>
    rows.map((r) =>
      serializeConversation(
        r.conversation,
        r.contact,
        r.preview,
        r.stageName,
        r.tags,
        r.lead,
        replies.get(r.conversation.id) ?? null,
        r.nextBookingAt
      )
    );
  const selectRows = () => db.select(conversationRowFields()).from(c).innerJoin(ct, eq(c.contactId, ct.id)).$dynamic();

  if (focus?.conversationId || focus?.contactId) {
    const rows = await selectRows()
      .where(
        scoped(
          c.organizationId,
          organizationId,
          eq(c.isTest, false),
          visible,
          focus.conversationId ? eq(c.id, focus.conversationId) : eq(ct.id, focus.contactId!)
        )
      )
      .limit(1);
    const replies = await getLastHumanReplies(rows.filter((r) => r.conversation.handoffAt).map((r) => r.conversation.id));
    return { conversations: serialize(rows, replies) };
  }

  const stageCond =
    p.stage !== "all"
      ? sql`exists (select 1 from lead l join pipeline_stage s on s.id = l.stage_id where l.contact_id = ${ct.id} and s.name = ${p.stage})`
      : undefined;
  const tagCond =
    p.tag !== "all"
      ? sql`exists (select 1 from contact_tag x where x.contact_id = ${ct.id} and x.tag_id = ${p.tag})`
      : undefined;
  // Base de los contadores: permisos + búsqueda + etapa + etiqueta (el «filtro de afuera» de antes).
  const base = [eq(c.isTest, false), visible, searchCondition(p.q), stageCond, tagCond];
  const channelCond = p.inbox === "all" ? undefined : eq(c.channel, p.inbox);
  const open = isNull(ct.blockedAt);

  const countRows = await db
    .select({
      channel: c.channel,
      total: sql<number>`count(*) filter (where ${open})::int`,
      unread: sql<number>`count(*) filter (where ${and(open, gt(c.unreadCount, 0))})::int`,
      mine: sql<number>`count(*) filter (where ${and(open, viewer ? eq(c.assignedUserId, viewer.userId) : sql`false`)})::int`,
      unassigned: sql<number>`count(*) filter (where ${and(open, isNull(c.assignedUserId))})::int`,
      overdue: sql<number>`count(*) filter (where ${and(open, overdueCondition(now))})::int`,
      window: sql<number>`count(*) filter (where ${and(open, windowCondition(now))})::int`,
      ad: sql<number>`count(*) filter (where ${and(open, adWindowCondition(now))})::int`,
      blocked: sql<number>`count(*) filter (where ${isNotNull(ct.blockedAt)})::int`,
    })
    .from(c)
    .innerJoin(ct, eq(c.contactId, ct.id))
    .where(scoped(c.organizationId, organizationId, ...base))
    .groupBy(c.channel);

  const counts: InboxCounts = { all: 0, unread: 0, mine: 0, unassigned: 0, overdue: 0, window: 0, ad: 0, blocked: 0, perChannel: {} };
  for (const r of countRows) {
    counts.perChannel[r.channel] = r.total;
    if (p.inbox !== "all" && r.channel !== p.inbox) continue;
    counts.all += r.total;
    counts.unread += r.unread;
    counts.mine += r.mine;
    counts.unassigned += r.unassigned;
    counts.overdue += r.overdue;
    counts.window += r.window;
    counts.ad += r.ad;
    counts.blocked += r.blocked;
  }

  const filterCond: SQL | undefined =
    p.filter === "blocked"
      ? isNotNull(ct.blockedAt)
      : p.filter === "unread"
        ? and(open, gt(c.unreadCount, 0))
        : p.filter === "mine"
          ? and(open, viewer ? eq(c.assignedUserId, viewer.userId) : sql`false`)
          : p.filter === "unassigned"
            ? and(open, isNull(c.assignedUserId))
            : p.filter === "overdue"
              ? and(open, overdueCondition(now))
              : p.filter === "window"
                ? and(open, windowCondition(now))
                : p.filter === "ad"
                  ? and(open, adWindowCondition(now))
                  : open;

  const rows = await selectRows()
    .where(scoped(c.organizationId, organizationId, ...base, channelCond, filterCond))
    .orderBy(desc(sql`coalesce(${c.lastMessageAt}, ${c.createdAt})`), desc(c.id))
    .limit(p.limit + 1)
    .offset(p.offset);

  const hasMore = rows.length > p.limit;
  const pageRows = rows.slice(0, p.limit);
  const replies = await getLastHumanReplies(pageRows.filter((r) => r.conversation.handoffAt).map((r) => r.conversation.id));

  // Opciones de los selectores: todas las etapas del embudo y las etiquetas de la organización.
  const [stageRows, tagRows] = await Promise.all([
    db
      .select({ name: schema.pipelineStage.name })
      .from(schema.pipelineStage)
      .where(eq(schema.pipelineStage.organizationId, organizationId))
      .orderBy(schema.pipelineStage.position),
    db
      .select({ id: schema.tag.id, name: schema.tag.name })
      .from(schema.tag)
      .where(eq(schema.tag.organizationId, organizationId))
      .orderBy(schema.tag.name),
  ]);

  return {
    conversations: serialize(pageRows, replies),
    hasMore,
    counts,
    stages: stageRows.map((r) => r.name),
    tags: tagRows,
  };
}

export async function getConversation(
  organizationId: string,
  conversationId: string,
  viewer?: Viewer
) {
  const db = getDb();
  const rows = await db
    .select({ conversation: schema.conversation, contact: schema.contact })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.id, conversationId)
      )
    )
    .limit(1);
  const row = rows[0] ?? null;
  // Un agente no distingue "no existe" de "no es tuya": ambas son null.
  if (row && viewer && !canSee(viewer, row.conversation)) return null;
  return row;
}

export async function listMessages(
  organizationId: string,
  conversationId: string,
  since?: Date
) {
  const db = getDb();
  return db
    .select({ message: schema.message, media: schema.mediaAsset })
    .from(schema.message)
    .leftJoin(
      schema.mediaAsset,
      eq(schema.message.mediaAssetId, schema.mediaAsset.id)
    )
    .where(
      scoped(
        schema.message.organizationId,
        organizationId,
        eq(schema.message.conversationId, conversationId),
        since ? gt(schema.message.createdAt, since) : undefined
      )
    )
    .orderBy(schema.message.createdAt);
}

export function serializeConversation(
  c: typeof schema.conversation.$inferSelect,
  contact: typeof schema.contact.$inferSelect,
  preview: string | null = null,
  stageName: string | null = null,
  tags: TagLite[] = [],
  lead: {
    amountCents: number | null;
    currency: string | null;
    priority: "alta" | "media" | "baja" | null;
  } | null = null,
  lastHumanReplyAt: Date | null = null,
  nextBookingAt: Date | string | null = null
): ConversationDto {
  return {
    id: c.id,
    channel: c.channel,
    contact: {
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      photoUrl: contactPhotoUrl(contact),
      channelId: channelIdOf(contact.channel, contact.waIdentity),
    },
    stageName,
    aiEnabled: c.aiEnabled,
    followupsPausedAt: c.followupsPausedAt?.toISOString() ?? null,
    nextBookingAt: nextBookingAt ? new Date(nextBookingAt).toISOString() : null,
    adWindowUntil: c.adWindowUntil?.toISOString() ?? null,
    assignedUserId: c.assignedUserId,
    assignedTeamId: c.assignedTeamId,
    handoffAt: c.handoffAt?.toISOString() ?? null,
    handoffReason: c.handoffReason,
    awaitingHuman: isAwaitingHuman({
      handoffAt: c.handoffAt,
      lastInboundAt: c.lastInboundAt,
      lastHumanReplyAt,
    }),
    lastInboundAt: c.lastInboundAt?.toISOString() ?? null,
    lastOutboundAt: c.lastOutboundAt?.toISOString() ?? null,
    leadAmountCents: lead?.amountCents ?? null,
    leadCurrency: lead?.currency ?? null,
    leadPriority: lead?.priority ?? null,
    lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
    unreadCount: c.unreadCount,
    windowOpen: isWindowOpen(c.lastInboundAt),
    windowRemainingMs: windowRemainingMs(c.lastInboundAt),
    preview,
    tags,
    blocked: toBlockInfo(contact),
  };
}

export async function updateConversation(
  organizationId: string,
  conversationId: string,
  patch: {
    aiEnabled?: boolean;
    followupsPaused?: boolean;
    reactivate?: boolean;
    markRead?: boolean;
    assignedUserId?: string | null;
    assignedTeamId?: string | null;
  }
) {
  const db = getDb();
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.aiEnabled !== undefined) set.aiEnabled = patch.aiEnabled;
  if (patch.reactivate) {
    set.handoffAt = null;
    set.handoffReason = null;
    set.handoffTakenAt = null;
    set.aiEnabled = patch.aiEnabled ?? true;
    // Vuelve la IA: los seguimientos que el escalamiento apagó vuelven a contar desde cero.
    if (patch.followupsPaused === undefined) {
      set.followupsPausedAt = null;
      set.retargetingSentAt = null;
      set.inactivityRemindersSent = 0;
    }
  }
  if (patch.followupsPaused !== undefined) {
    set.followupsPausedAt = patch.followupsPaused ? new Date() : null;
    // Reactivar también reinicia la racha: vuelve a contar desde cero.
    if (!patch.followupsPaused) {
      set.retargetingSentAt = null;
      set.inactivityRemindersSent = 0;
    }
  }
  if (patch.markRead) set.unreadCount = 0;
  if (patch.assignedUserId !== undefined) set.assignedUserId = patch.assignedUserId;
  if (patch.assignedTeamId !== undefined) set.assignedTeamId = patch.assignedTeamId;

  const updated = await db
    .update(schema.conversation)
    .set(set)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.id, conversationId)
      )
    )
    .returning();
  return updated[0] ?? null;
}

/** El ID del contacto en su canal, sin el prefijo interno (`fb:`, `ig:`, `tg:`). WhatsApp y Correo ya se muestran por teléfono/correo. */
function channelIdOf(channel: string, waIdentity: string): string | null {
  const prefix = { messenger: "fb:", instagram: "ig:", telegram: "tg:", email: MAIL_PREFIX }[
    channel as "messenger" | "instagram" | "telegram" | "email"
  ];
  if (!prefix || !waIdentity.startsWith(prefix)) return null;
  return waIdentity.slice(prefix.length) || null;
}
