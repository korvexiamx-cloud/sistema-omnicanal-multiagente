import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { PRIORITIES } from "@/lib/tickets";
import { deleteTask, updateTask } from "@/server/tasks/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4000).optional().nullable(),
  dueDate: z.string().datetime().optional().nullable(),
  status: z.enum(["pendiente", "en_proceso", "realizada", "cancelada"]).optional(),
  priority: z.enum(PRIORITIES).optional(),
  ticketId: z.string().min(1).optional().nullable(),
  assignedToUserId: z.string().min(1).optional().nullable(),
});

export const PATCH = withCapability("tasks", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const { dueDate, ...rest } = body.data;
  const ok = await updateTask(session.organizationId, id, {
    ...rest,
    ...(dueDate !== undefined ? { dueDate: dueDate ? new Date(dueDate) : null } : {}),
  });
  if (!ok) return apiError(404, "not_found", "Tarea no encontrada");
  return Response.json({ ok: true });
});

export const DELETE = withCapability("tasks", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const ok = await deleteTask(session.organizationId, id);
  if (!ok) return apiError(404, "not_found", "Tarea no encontrada");
  return Response.json({ ok: true });
});
