import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { PRIORITIES, TICKET_STATUSES, ticketCreateSchema, type Priority, type TicketStatus } from "@/lib/tickets";
import { createTicket, listTickets, ticketCounts, TicketError } from "@/server/tickets/service";

export const dynamic = "force-dynamic";

/** Lista de tickets con filtros por estado, prioridad, responsable (`me`, `none` o un id) y búsqueda. */
export const GET = withPage("tickets", async (session, req: Request) => {
  const url = new URL(req.url);
  // Solo conteos (menú): evita traer la lista completa.
  if (url.searchParams.get("counts") === "1") {
    return Response.json({ counts: await ticketCounts(session.organizationId, session.userId) });
  }
  const status = url.searchParams.get("status") as TicketStatus | null;
  const priority = url.searchParams.get("priority") as Priority | null;
  const assigneeRaw = url.searchParams.get("assignee")?.trim() || undefined;
  const tickets = await listTickets(session.organizationId, {
    status: status && (TICKET_STATUSES as readonly string[]).includes(status) ? status : undefined,
    priority: priority && (PRIORITIES as readonly string[]).includes(priority) ? priority : undefined,
    assignee: assigneeRaw === "me" ? session.userId : assigneeRaw,
    q: url.searchParams.get("q") ?? undefined,
    contactId: url.searchParams.get("contactId") ?? undefined,
    conversationId: url.searchParams.get("conversationId") ?? undefined,
  });
  return Response.json({ tickets, counts: await ticketCounts(session.organizationId, session.userId) });
});

/** Nuevo ticket (también desde una conversación de la Bandeja: `conversationId`). */
export const POST = withCapability("tickets", async (session, req: Request) => {
  const body = await parseBody(req, ticketCreateSchema);
  if (!body.ok) return body.response;
  try {
    const ticket = await createTicket({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      title: body.data.title,
      description: body.data.description,
      contactId: body.data.contactId,
      conversationId: body.data.conversationId,
      priority: body.data.priority,
      assignedToUserId: body.data.assignedToUserId,
      dueDate: body.data.dueDate ? new Date(body.data.dueDate) : null,
    });
    return Response.json({ ticket }, { status: 201 });
  } catch (err) {
    if (err instanceof TicketError) return apiError(err.status, "ticket_error", err.message);
    throw err;
  }
});
