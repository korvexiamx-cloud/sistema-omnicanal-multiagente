import { and, eq } from "drizzle-orm";
import { apiError, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { publish } from "@/server/events/bus";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; blockId: string }> };

/** Quita un cierre de ese lugar (solo cierres suyos, nunca una cita). */
export const DELETE = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id, blockId } = await ctx.params;
  const removed = await getDb()
    .delete(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        session.organizationId,
        and(eq(schema.booking.id, blockId), eq(schema.booking.kind, "block"), eq(schema.booking.locationId, id))
      )
    )
    .returning({ id: schema.booking.id });
  if (removed.length === 0) return apiError(404, "not_found", "Cierre no encontrado");
  publish(session.organizationId, { type: "booking.updated", data: { bookingId: blockId } });
  return Response.json({ deleted: true });
});
