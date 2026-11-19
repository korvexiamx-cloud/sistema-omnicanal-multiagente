import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { deleteLeadItem, setLeadItemStatus } from "@/server/leads/items";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; itemId: string }> };

async function contactOfLead(organizationId: string, leadId: string): Promise<string | null> {
  const rows = await getDb()
    .select({ contactId: schema.lead.contactId })
    .from(schema.lead)
    .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.id, leadId)))
    .limit(1);
  return rows[0]?.contactId ?? null;
}

const patchSchema = z
  .object({ status: z.enum(["interesado", "agendado", "comprado", "cancelado"]) })
  .strict();

/** Solo las filas capturadas a mano: las que nacen de una cita se rigen por la cita. */
export const PATCH = withCapability("pipeline_edit", async (session, req: Request, ctx: Params) => {
  const { id, itemId } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const contactId = await contactOfLead(session.organizationId, id);
  if (!contactId) return apiError(404, "not_found", "Trato no encontrado");
  const ok = await setLeadItemStatus(session.organizationId, contactId, itemId, body.data.status);
  if (!ok) return apiError(404, "not_found", "No se encontró (o viene de una cita y no se edita a mano)");
  return Response.json({ updated: true });
});

export const DELETE = withCapability("pipeline_edit", async (session, _req: Request, ctx: Params) => {
  const { id, itemId } = await ctx.params;
  const contactId = await contactOfLead(session.organizationId, id);
  if (!contactId) return apiError(404, "not_found", "Trato no encontrado");
  const ok = await deleteLeadItem(session.organizationId, contactId, itemId);
  if (!ok) return apiError(404, "not_found", "No se encontró (o viene de una cita y no se borra a mano)");
  return Response.json({ deleted: true });
});
