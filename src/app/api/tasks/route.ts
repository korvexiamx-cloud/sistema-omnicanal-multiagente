import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { PRIORITIES, type Priority } from "@/lib/tickets";
import { TASK_STATUSES, type TaskStatus } from "@/lib/tasks";
import { createTask, listTasks } from "@/server/tasks/service";

export const dynamic = "force-dynamic";

/**
 * Lista de tareas de la organización. Filtros: contacto, estado, prioridad,
 * responsable (`me`, `none` o un id) y `overdue=1` (vencidas y abiertas).
 */
export const GET = withPage("tasks", async (session, req: Request) => {
  const url = new URL(req.url);
  const contactId = url.searchParams.get("contactId")?.trim() || undefined;
  const statusParam = url.searchParams.get("status")?.trim() as TaskStatus | undefined;
  const priorityParam = url.searchParams.get("priority")?.trim() as Priority | undefined;
  const assigneeRaw = url.searchParams.get("assignee")?.trim() || undefined;

  const tasks = await listTasks(session.organizationId, {
    contactId,
    status: statusParam && TASK_STATUSES.includes(statusParam) ? statusParam : undefined,
    priority: priorityParam && (PRIORITIES as readonly string[]).includes(priorityParam) ? priorityParam : undefined,
    assignee: assigneeRaw === "me" ? session.userId : assigneeRaw,
    overdue: url.searchParams.get("overdue") === "1",
  });
  return Response.json({ tasks });
});

const createSchema = z.object({
  /** Opcional: una tarea interna no necesita contacto. */
  contactId: z.string().min(1).nullish(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).optional(),
  dueDate: z.string().datetime().optional().nullable(),
  priority: z.enum(PRIORITIES).optional(),
  ticketId: z.string().min(1).nullish(),
  leadId: z.string().min(1).nullish(),
  conversationId: z.string().min(1).nullish(),
  assignedToUserId: z.string().min(1).optional().nullable(),
});

export const POST = withCapability("tasks", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const task = await createTask({
    organizationId: session.organizationId,
    contactId: body.data.contactId ?? null,
    title: body.data.title,
    description: body.data.description ?? null,
    dueDate: body.data.dueDate ? new Date(body.data.dueDate) : null,
    priority: body.data.priority,
    ticketId: body.data.ticketId ?? null,
    leadId: body.data.leadId ?? null,
    conversationId: body.data.conversationId ?? null,
    assignedToUserId: body.data.assignedToUserId ?? null,
    createdByUserId: session.userId,
  });
  if (!task) return apiError(404, "not_found", "Alguno de los vínculos (contacto, ticket, trato o conversación) no existe");

  return Response.json({ task }, { status: 201 });
});
