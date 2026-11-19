import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { notifyTicketCreated } from "@/server/notify/events";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type {
  Priority,
  TicketCommentDto,
  TicketDto,
  TicketEventDto,
  TicketStatus,
} from "@/lib/tickets";
import { publish } from "@/server/events/bus";

type TicketRow = typeof schema.ticket.$inferSelect;

export class TicketError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

function serialize(
  row: TicketRow,
  names: { contactName: string | null; assignedToName: string | null; createdByName: string | null }
): TicketDto {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    source: row.source,
    contactId: row.contactId,
    contactName: names.contactName,
    conversationId: row.conversationId,
    assignedToUserId: row.assignedToUserId,
    assignedToName: names.assignedToName,
    createdByUserId: row.createdByUserId,
    createdByName: names.createdByName,
    dueDate: row.dueDate?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const assignee = schema.user;

type TicketFilters = {
  status?: TicketStatus;
  priority?: Priority;
  /** id de usuario o `none` (sin responsable). */
  assignee?: string;
  q?: string;
  contactId?: string;
  conversationId?: string;
};

async function selectTickets(organizationId: string, where: (ReturnType<typeof eq> | undefined)[], limit = 500) {
  const creator = getDb().$with("creator").as(getDb().select({ id: schema.user.id, name: schema.user.name }).from(schema.user));
  const rows = await getDb()
    .with(creator)
    .select({
      ticket: schema.ticket,
      contactName: schema.contact.name,
      assignedToName: assignee.name,
      createdByName: creator.name,
    })
    .from(schema.ticket)
    .leftJoin(schema.contact, eq(schema.contact.id, schema.ticket.contactId))
    .leftJoin(assignee, eq(assignee.id, schema.ticket.assignedToUserId))
    .leftJoin(creator, eq(creator.id, schema.ticket.createdByUserId))
    .where(scoped(schema.ticket.organizationId, organizationId, ...where))
    .orderBy(desc(schema.ticket.createdAt))
    .limit(limit);
  return rows.map((r) => serialize(r.ticket, { contactName: r.contactName, assignedToName: r.assignedToName, createdByName: r.createdByName }));
}

export async function listTickets(organizationId: string, f: TicketFilters = {}): Promise<TicketDto[]> {
  const q = f.q?.trim();
  const num = q && /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
  return selectTickets(organizationId, [
    f.status ? eq(schema.ticket.status, f.status) : undefined,
    f.priority ? eq(schema.ticket.priority, f.priority) : undefined,
    f.assignee === "none"
      ? (sql`${schema.ticket.assignedToUserId} is null` as never)
      : f.assignee
        ? eq(schema.ticket.assignedToUserId, f.assignee)
        : undefined,
    f.contactId ? eq(schema.ticket.contactId, f.contactId) : undefined,
    f.conversationId ? eq(schema.ticket.conversationId, f.conversationId) : undefined,
    q
      ? (or(
          ilike(schema.ticket.title, `%${q}%`),
          ilike(schema.ticket.description, `%${q}%`),
          ilike(schema.contact.name, `%${q}%`),
          num !== null ? eq(schema.ticket.number, num) : undefined
        ) as never)
      : undefined,
  ]);
}

export async function getTicket(organizationId: string, id: string) {
  const [ticket] = await selectTickets(organizationId, [eq(schema.ticket.id, id)], 1);
  if (!ticket) return null;
  const db = getDb();
  const comments = await db
    .select({ c: schema.ticketComment, name: schema.user.name })
    .from(schema.ticketComment)
    .leftJoin(schema.user, eq(schema.user.id, schema.ticketComment.authorUserId))
    .where(scoped(schema.ticketComment.organizationId, organizationId, eq(schema.ticketComment.ticketId, id)))
    .orderBy(asc(schema.ticketComment.createdAt));
  const events = await db
    .select({ e: schema.ticketEvent, name: schema.user.name })
    .from(schema.ticketEvent)
    .leftJoin(schema.user, eq(schema.user.id, schema.ticketEvent.actorUserId))
    .where(scoped(schema.ticketEvent.organizationId, organizationId, eq(schema.ticketEvent.ticketId, id)))
    .orderBy(asc(schema.ticketEvent.createdAt));
  return {
    ticket,
    comments: comments.map<TicketCommentDto>((r) => ({
      id: r.c.id,
      authorUserId: r.c.authorUserId,
      authorName: r.name,
      body: r.c.body,
      createdAt: r.c.createdAt.toISOString(),
    })),
    events: events.map<TicketEventDto>((r) => ({
      id: r.e.id,
      actorUserId: r.e.actorUserId,
      actorName: r.name,
      kind: r.e.kind,
      fromValue: r.e.fromValue,
      toValue: r.e.toValue,
      createdAt: r.e.createdAt.toISOString(),
    })),
  };
}

async function recordEvent(
  organizationId: string,
  ticketId: string,
  actorUserId: string | null,
  kind: string,
  fromValue: string | null,
  toValue: string | null
) {
  await getDb().insert(schema.ticketEvent).values({
    id: newId("ticketEvent"),
    organizationId,
    ticketId,
    actorUserId,
    kind,
    fromValue,
    toValue,
  });
}

/** Los vínculos deben existir y ser de ESTA organización. */
async function assertLinks(organizationId: string, links: { contactId?: string | null; conversationId?: string | null; assignedToUserId?: string | null }) {
  const db = getDb();
  if (links.contactId) {
    const r = await db.select({ id: schema.contact.id }).from(schema.contact).where(and(eq(schema.contact.id, links.contactId), eq(schema.contact.organizationId, organizationId))).limit(1);
    if (!r[0]) throw new TicketError(404, "Contacto no encontrado");
  }
  if (links.conversationId) {
    const r = await db.select({ id: schema.conversation.id }).from(schema.conversation).where(and(eq(schema.conversation.id, links.conversationId), eq(schema.conversation.organizationId, organizationId))).limit(1);
    if (!r[0]) throw new TicketError(404, "Conversación no encontrada");
  }
  if (links.assignedToUserId) {
    const r = await db.select({ id: schema.member.id }).from(schema.member).where(and(eq(schema.member.userId, links.assignedToUserId), eq(schema.member.organizationId, organizationId))).limit(1);
    if (!r[0]) throw new TicketError(404, "Esa persona no es del equipo");
  }
}

export async function createTicket(input: {
  organizationId: string;
  actorUserId: string | null;
  source?: "manual" | "ai";
  title: string;
  description?: string | null;
  contactId?: string | null;
  conversationId?: string | null;
  priority?: Priority;
  assignedToUserId?: string | null;
  dueDate?: Date | null;
}): Promise<TicketDto> {
  await assertLinks(input.organizationId, input);
  const db = getDb();
  // Si solo viene la conversación, el contacto sale de ella.
  let contactId = input.contactId ?? null;
  if (!contactId && input.conversationId) {
    const c = await db.select({ contactId: schema.conversation.contactId }).from(schema.conversation).where(eq(schema.conversation.id, input.conversationId)).limit(1);
    contactId = c[0]?.contactId ?? null;
  }
  // Consecutivo por organización; si dos tickets nacen a la vez, el índice único hace reintentar.
  for (let attempt = 0; attempt < 5; attempt++) {
    const next = await db
      .select({ n: sql<number>`coalesce(max(${schema.ticket.number}), 0) + 1` })
      .from(schema.ticket)
      .where(eq(schema.ticket.organizationId, input.organizationId));
    const number = Number(next[0]?.n ?? 1);
    try {
      const [row] = await db
        .insert(schema.ticket)
        .values({
          id: newId("ticket"),
          organizationId: input.organizationId,
          number,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          contactId,
          conversationId: input.conversationId ?? null,
          priority: input.priority ?? "media",
          assignedToUserId: input.assignedToUserId ?? null,
          createdByUserId: input.actorUserId,
          source: input.source ?? "manual",
          dueDate: input.dueDate ?? null,
        })
        .returning();
      await recordEvent(input.organizationId, row!.id, input.actorUserId, "created", null, null);
      publish(input.organizationId, { type: "ticket.updated", data: { ticketId: row!.id, created: true } });
      void notifyTicketCreated(input.organizationId, {
        number: row!.number,
        title: row!.title,
        priority: row!.priority,
        assignedToUserId: row!.assignedToUserId,
        source: row!.source,
      });
      const full = await getTicket(input.organizationId, row!.id);
      return full!.ticket;
    } catch (err) {
      if (attempt === 4 || !String((err as { code?: string }).code ?? "").startsWith("23505")) throw err;
    }
  }
  throw new TicketError(500, "No se pudo numerar el ticket");
}

export async function updateTicket(
  organizationId: string,
  id: string,
  actorUserId: string | null,
  patch: {
    title?: string;
    description?: string | null;
    status?: TicketStatus;
    priority?: Priority;
    assignedToUserId?: string | null;
    dueDate?: Date | null;
  }
): Promise<TicketDto | null> {
  const db = getDb();
  const current = (await db.select().from(schema.ticket).where(and(eq(schema.ticket.id, id), eq(schema.ticket.organizationId, organizationId))).limit(1))[0];
  if (!current) return null;
  if (patch.assignedToUserId !== undefined) await assertLinks(organizationId, { assignedToUserId: patch.assignedToUserId });
  const set: Partial<typeof schema.ticket.$inferInsert> = { updatedAt: new Date() };
  const events: [string, string | null, string | null][] = [];
  if (patch.title !== undefined && patch.title.trim() !== current.title) {
    set.title = patch.title.trim();
    events.push(["title", current.title, set.title]);
  }
  if (patch.description !== undefined) set.description = patch.description?.trim() || null;
  if (patch.priority !== undefined && patch.priority !== current.priority) {
    set.priority = patch.priority;
    events.push(["priority", current.priority, patch.priority]);
  }
  if (patch.status !== undefined && patch.status !== current.status) {
    set.status = patch.status;
    set.resolvedAt = patch.status === "resuelto" || patch.status === "cerrado" ? (current.resolvedAt ?? new Date()) : null;
    set.closedAt = patch.status === "cerrado" ? new Date() : null;
    events.push(["status", current.status, patch.status]);
  }
  if (patch.assignedToUserId !== undefined && (patch.assignedToUserId ?? null) !== current.assignedToUserId) {
    set.assignedToUserId = patch.assignedToUserId ?? null;
    const names = await db
      .select({ id: schema.user.id, name: schema.user.name })
      .from(schema.user)
      .where(inArray(schema.user.id, [current.assignedToUserId, patch.assignedToUserId].filter((x): x is string => Boolean(x))));
    const nameOf = (uid: string | null | undefined) => (uid ? (names.find((n) => n.id === uid)?.name ?? null) : null);
    events.push(["assignee", nameOf(current.assignedToUserId), nameOf(patch.assignedToUserId)]);
  }
  if (patch.dueDate !== undefined) {
    set.dueDate = patch.dueDate;
    events.push(["due", current.dueDate?.toISOString() ?? null, patch.dueDate?.toISOString() ?? null]);
  }
  await db.update(schema.ticket).set(set).where(eq(schema.ticket.id, id));
  for (const [kind, from, to] of events) await recordEvent(organizationId, id, actorUserId, kind, from, to);
  publish(organizationId, { type: "ticket.updated", data: { ticketId: id } });
  return (await getTicket(organizationId, id))?.ticket ?? null;
}

export async function addComment(organizationId: string, ticketId: string, authorUserId: string, body: string): Promise<TicketCommentDto | null> {
  const db = getDb();
  const t = await db.select({ id: schema.ticket.id }).from(schema.ticket).where(and(eq(schema.ticket.id, ticketId), eq(schema.ticket.organizationId, organizationId))).limit(1);
  if (!t[0]) return null;
  const [row] = await db
    .insert(schema.ticketComment)
    .values({ id: newId("ticketComment"), organizationId, ticketId, authorUserId, body: body.trim() })
    .returning();
  await db.update(schema.ticket).set({ updatedAt: new Date() }).where(eq(schema.ticket.id, ticketId));
  publish(organizationId, { type: "ticket.updated", data: { ticketId } });
  const u = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, authorUserId)).limit(1);
  return { id: row!.id, authorUserId, authorName: u[0]?.name ?? null, body: row!.body, createdAt: row!.createdAt.toISOString() };
}

/** Conteos para el menú: tickets abiertos y, de ellos, los míos. */
export async function ticketCounts(organizationId: string, userId: string) {
  const rows = await getDb()
    .select({
      open: sql<number>`count(*)::int`,
      mine: sql<number>`count(*) filter (where ${schema.ticket.assignedToUserId} = ${userId})::int`,
      unassigned: sql<number>`count(*) filter (where ${schema.ticket.assignedToUserId} is null)::int`,
    })
    .from(schema.ticket)
    .where(scoped(schema.ticket.organizationId, organizationId, inArray(schema.ticket.status, ["abierto", "en_proceso"])));
  return { open: rows[0]?.open ?? 0, mine: rows[0]?.mine ?? 0, unassigned: rows[0]?.unassigned ?? 0 };
}

/** ¿Esta conversación ya tiene un ticket abierto registrado por el agente? (evita duplicados) */
export async function openAiTicketForConversation(organizationId: string, conversationId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.ticket.id })
    .from(schema.ticket)
    .where(
      scoped(
        schema.ticket.organizationId,
        organizationId,
        eq(schema.ticket.conversationId, conversationId),
        eq(schema.ticket.source, "ai"),
        inArray(schema.ticket.status, ["abierto", "en_proceso"])
      )
    )
    .limit(1);
  return rows.length > 0;
}
