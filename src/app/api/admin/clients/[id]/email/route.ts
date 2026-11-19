import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { updateClientOwnerEmail } from "@/server/admin/clients";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });

/** Corrige el correo del dueño del cliente (el que usa para entrar al CRM). */
export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const result = await updateClientOwnerEmail(id, body.data.email);
  if (!result.ok) return apiError(422, "invalid_email", result.message);
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "admin.owner_email.patch",
    entityType: "organization",
    entityId: id,
  });
  return Response.json({ ok: true });
});
