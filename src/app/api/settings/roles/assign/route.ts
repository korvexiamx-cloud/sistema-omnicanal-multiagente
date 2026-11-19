import { z } from "zod";
import { apiError, parseBody, withManager } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { assignRole, RoleError } from "@/server/roles/service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ memberId: z.string().min(1), roleId: z.string().min(1) });

/** Asigna UN rol a un miembro (se hace en «Miembros»). Solo propietario/administrador. */
export const POST = withManager(async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    const out = await assignRole(session, body.data.memberId, body.data.roleId);
    await logAudit({
      organizationId: session.organizationId,
      actor: { userId: session.userId },
      action: "team_member.role_changed",
      entityType: "member",
      entityId: body.data.memberId,
      metadata: { member: out.memberName, from: out.before, to: out.after, roleId: body.data.roleId },
    });
    return Response.json({ ok: true, role: out.after });
  } catch (err) {
    if (err instanceof RoleError) return apiError(err.status, "role_error", err.message);
    throw err;
  }
});
