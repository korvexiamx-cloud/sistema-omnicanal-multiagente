import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  memberId: z.string().min(1),
  role: z.enum(["admin", "member"]),
});

/**
 * Cambia un miembro entre Administrador y Agente. Solo el propietario, y el
 * propietario mismo no se puede degradar (la organización se quedaría sin él).
 */
export const PATCH = withAuth(async (session, req: Request) => {
  if (session.role !== "owner") {
    return apiError(403, "forbidden", "Solo el propietario puede cambiar roles");
  }
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const updated = await getDb()
    .update(schema.member)
    .set({ role: body.data.role })
    .where(
      and(
        eq(schema.member.organizationId, session.organizationId),
        eq(schema.member.id, body.data.memberId),
        // el propietario no se toca: solo se pasa de admin a agente o al revés
        eq(schema.member.role, body.data.role === "admin" ? "member" : "admin")
      )
    )
    .returning({ id: schema.member.id });
  if (!updated[0]) return apiError(404, "not_found", "Miembro no encontrado o no editable");

  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "team_member.role_changed",
    entityType: "member",
    entityId: body.data.memberId,
    metadata: { newRole: body.data.role },
  });

  return Response.json({ ok: true });
});
