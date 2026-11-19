import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { ticketPatchSchema } from "@/lib/tickets";
import { getTicket, TicketError, updateTicket } from "@/server/tickets/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Un ticket con sus comentarios internos y su historial de cambios. */
export const GET = withPage("tickets", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const found = await getTicket(session.organizationId, id);
  if (!found) return apiError(404, "not_found", "Ticket no encontrado");
  return Response.json(found);
});

export const PATCH = withCapability("tickets", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, ticketPatchSchema);
  if (!body.ok) return body.response;
  try {
    const { dueDate, ...rest } = body.data;
    const ticket = await updateTicket(session.organizationId, id, session.userId, {
      ...rest,
      ...(dueDate !== undefined ? { dueDate: dueDate ? new Date(dueDate) : null } : {}),
    });
    if (!ticket) return apiError(404, "not_found", "Ticket no encontrado");
    return Response.json({ ticket });
  } catch (err) {
    if (err instanceof TicketError) return apiError(err.status, "ticket_error", err.message);
    throw err;
  }
});
