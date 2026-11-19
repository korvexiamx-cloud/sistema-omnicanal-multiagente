import { and, eq } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canEditProfessionalAgenda } from "@/server/agenda/access";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { ensureMemberProfiles, listProfessionals } from "@/server/agenda/resources";
import { publish } from "@/server/events/bus";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string; blockId: string }> };

/** Quita un bloqueo de esa persona (solo bloqueos suyos, nunca una cita). */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { userId, blockId } = await ctx.params;
  await ensureMemberProfiles(session.organizationId);
  const pro = (await listProfessionals(session.organizationId)).find((p) => p.userId === userId);
  if (!pro) return apiError(404, "not_found", "Miembro no encontrado");
  if (!(await canEditProfessionalAgenda(session, pro.id))) {
    return apiError(403, "forbidden", "Solo puedes editar tu propia agenda.");
  }
  const removed = await getDb()
    .delete(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        session.organizationId,
        and(
          eq(schema.booking.id, blockId),
          eq(schema.booking.kind, "block"),
          eq(schema.booking.professionalId, pro.id)
        )
      )
    )
    .returning({ id: schema.booking.id });
  if (removed.length === 0) return apiError(404, "not_found", "Bloqueo no encontrado");
  publish(session.organizationId, { type: "booking.updated", data: { bookingId: blockId } });
  return Response.json({ deleted: true });
});
