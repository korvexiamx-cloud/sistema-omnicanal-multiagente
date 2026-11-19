import { z } from "zod";
import { apiError, parseBody, withManager } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { deleteRole, RoleError, updateRole } from "@/server/roles/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  description: z.string().trim().max(200).nullish(),
  capabilities: z.array(z.string()).max(60).optional(),
  pages: z.array(z.string()).max(100).optional(),
});

const diff = (before: string[], after: string[]) => ({
  added: after.filter((x) => !before.includes(x)),
  removed: before.filter((x) => !after.includes(x)),
});

/** Edita un rol (nombre, capacidades, páginas). Propietario y Administrador no se editan. */
export const PATCH = withManager(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  try {
    const out = await updateRole(session.organizationId, id, body.data);
    if (!out) return apiError(404, "not_found", "Rol no encontrado");
    await logAudit({
      organizationId: session.organizationId,
      actor: { userId: session.userId },
      action: "role.updated",
      entityType: "role",
      entityId: id,
      metadata: {
        name: out.after.name,
        renamedFrom: out.before.name !== out.after.name ? out.before.name : undefined,
        capabilities: diff(out.before.capabilities, out.after.capabilities),
        pages: diff(out.before.pages, out.after.pages),
      },
    });
    return Response.json({ role: out.after });
  } catch (err) {
    if (err instanceof RoleError) return apiError(err.status, "role_error", err.message);
    throw err;
  }
});

/** Elimina un rol personalizado (los base no; y no si hay personas con él). */
export const DELETE = withManager(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  try {
    const removed = await deleteRole(session.organizationId, id);
    if (!removed) return apiError(404, "not_found", "Rol no encontrado");
    await logAudit({
      organizationId: session.organizationId,
      actor: { userId: session.userId },
      action: "role.deleted",
      entityType: "role",
      entityId: id,
      metadata: { name: removed.name },
    });
    return Response.json({ deleted: true });
  } catch (err) {
    if (err instanceof RoleError) return apiError(err.status, "role_error", err.message);
    throw err;
  }
});
