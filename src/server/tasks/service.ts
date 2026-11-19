import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { TaskDto, TaskStatus } from "@/lib/tasks";
import type { Priority } from "@/lib/tickets";

type TaskRow = typeof schema.task.$inferSelect;

function serialize(
  row: TaskRow,
  extra: { contactName: string | null; assignedToName: string | null; ticketNumber: number | null }
): TaskDto {
  return {
    id: row.id,
    contactId: row.contactId,
    contactName: extra.contactName,
    title: row.title,
    description: row.description,
    dueDate: row.dueDate?.toISOString() ?? null,
    status: row.status,
    priority: row.priority,
    ticketId: row.ticketId,
    ticketNumber: extra.ticketNumber,
    leadId: row.leadId,
    conversationId: row.conversationId,
    createdByUserId: row.createdByUserId,
    assignedToUserId: row.assignedToUserId,
    assignedToName: extra.assignedToName,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Todas las tareas de la organización, con el nombre del contacto (si lo
 * tienen), del responsable y el número del ticket vinculado. `assignee`:
 * un id de usuario, `none` (sin responsable).
 */
export async function listTasks(
  organizationId: string,
  filters: { contactId?: string; status?: TaskStatus; assignee?: string; priority?: Priority; overdue?: boolean } = {}
): Promise<TaskDto[]> {
  const db = getDb();
  const rows = await db
    .select({
      task: schema.task,
      contactName: schema.contact.name,
      assignedToName: schema.user.name,
      ticketNumber: schema.ticket.number,
    })
    .from(schema.task)
    .leftJoin(schema.contact, eq(schema.contact.id, schema.task.contactId))
    .leftJoin(schema.user, eq(schema.user.id, schema.task.assignedToUserId))
    .leftJoin(schema.ticket, eq(schema.ticket.id, schema.task.ticketId))
    .where(
      scoped(
        schema.task.organizationId,
        organizationId,
        filters.contactId ? eq(schema.task.contactId, filters.contactId) : undefined,
        filters.status ? eq(schema.task.status, filters.status) : undefined,
        filters.priority ? eq(schema.task.priority, filters.priority) : undefined,
        filters.assignee === "none"
          ? sql`${schema.task.assignedToUserId} is null`
          : filters.assignee
            ? eq(schema.task.assignedToUserId, filters.assignee)
            : undefined,
        filters.overdue
          ? and(inArray(schema.task.status, ["pendiente", "en_proceso"]), lt(schema.task.dueDate, new Date()))
          : undefined
      )
    )
    .orderBy(desc(schema.task.createdAt));

  return rows.map((r) => serialize(r.task, { contactName: r.contactName, assignedToName: r.assignedToName, ticketNumber: r.ticketNumber }));
}

/** Resumen para el menú y la alerta: tareas vencidas y abiertas, mías y del equipo. */
export async function taskSummary(organizationId: string, userId: string) {
  const open = inArray(schema.task.status, ["pendiente", "en_proceso"]);
  const rows = await getDb()
    .select({
      mine: sql<number>`count(*) filter (where ${schema.task.assignedToUserId} = ${userId})::int`,
      mineOverdue: sql<number>`count(*) filter (where ${schema.task.assignedToUserId} = ${userId} and ${schema.task.dueDate} < now())::int`,
      overdue: sql<number>`count(*) filter (where ${schema.task.dueDate} < now())::int`,
    })
    .from(schema.task)
    .where(scoped(schema.task.organizationId, organizationId, open));
  return { openMine: rows[0]?.mine ?? 0, overdueMine: rows[0]?.mineOverdue ?? 0, overdueAll: rows[0]?.overdue ?? 0 };
}

export async function createTask(input: {
  organizationId: string;
  contactId?: string | null;
  title: string;
  description?: string | null;
  dueDate?: Date | null;
  priority?: Priority;
  ticketId?: string | null;
  leadId?: string | null;
  conversationId?: string | null;
  assignedToUserId?: string | null;
  createdByUserId: string;
}): Promise<TaskDto | null> {
  const db = getDb();

  // Todo vínculo tiene que existir y ser de ESTA organización — si no, un id de
  // otra org crearía una tarea huérfana o filtraría datos.
  let contactName: string | null = null;
  if (input.contactId) {
    const contact = await db
      .select({ name: schema.contact.name })
      .from(schema.contact)
      .where(and(eq(schema.contact.id, input.contactId), eq(schema.contact.organizationId, input.organizationId)))
      .limit(1);
    if (!contact[0]) return null;
    contactName = contact[0].name;
  }
  let ticketNumber: number | null = null;
  if (input.ticketId) {
    const t = await db
      .select({ number: schema.ticket.number })
      .from(schema.ticket)
      .where(and(eq(schema.ticket.id, input.ticketId), eq(schema.ticket.organizationId, input.organizationId)))
      .limit(1);
    if (!t[0]) return null;
    ticketNumber = t[0].number;
  }
  for (const [table, id] of [
    [schema.lead, input.leadId],
    [schema.conversation, input.conversationId],
  ] as const) {
    if (!id) continue;
    const ok = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), eq(table.organizationId, input.organizationId)))
      .limit(1);
    if (!ok[0]) return null;
  }

  if (input.assignedToUserId && !(await isOrgMember(input.organizationId, input.assignedToUserId))) return null;

  const inserted = await db
    .insert(schema.task)
    .values({
      id: newId("task"),
      organizationId: input.organizationId,
      contactId: input.contactId ?? null,
      title: input.title,
      description: input.description ?? null,
      dueDate: input.dueDate ?? null,
      priority: input.priority ?? "media",
      ticketId: input.ticketId ?? null,
      leadId: input.leadId ?? null,
      conversationId: input.conversationId ?? null,
      assignedToUserId: input.assignedToUserId ?? null,
      createdByUserId: input.createdByUserId,
    })
    .returning();
  const row = inserted[0];
  if (!row) return null;

  let assignedToName: string | null = null;
  if (row.assignedToUserId) {
    const u = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, row.assignedToUserId)).limit(1);
    assignedToName = u[0]?.name ?? null;
  }
  return serialize(row, { contactName, assignedToName, ticketNumber });
}

/** ¿La persona pertenece a ESTA organización? Un responsable de otra no se acepta. */
async function isOrgMember(organizationId: string, userId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId)))
    .limit(1);
  return Boolean(rows[0]);
}

export async function updateTask(
  organizationId: string,
  id: string,
  patch: {
    title?: string;
    description?: string | null;
    dueDate?: Date | null;
    status?: TaskStatus;
    priority?: Priority;
    ticketId?: string | null;
    assignedToUserId?: string | null;
  }
): Promise<boolean> {
  const db = getDb();
  if (patch.ticketId) {
    // El vínculo debe ser de ESTA organización.
    const t = await db
      .select({ id: schema.ticket.id })
      .from(schema.ticket)
      .where(and(eq(schema.ticket.id, patch.ticketId), eq(schema.ticket.organizationId, organizationId)))
      .limit(1);
    if (!t[0]) return false;
  }
  if (patch.assignedToUserId && !(await isOrgMember(organizationId, patch.assignedToUserId))) return false;
  const updated = await db
    .update(schema.task)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(schema.task.id, id), eq(schema.task.organizationId, organizationId)))
    .returning({ id: schema.task.id });
  return Boolean(updated[0]);
}

export async function deleteTask(organizationId: string, id: string): Promise<boolean> {
  const db = getDb();
  const deleted = await db
    .delete(schema.task)
    .where(and(eq(schema.task.id, id), eq(schema.task.organizationId, organizationId)))
    .returning({ id: schema.task.id });
  return Boolean(deleted[0]);
}

