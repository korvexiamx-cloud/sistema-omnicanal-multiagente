import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addLeadItem, listLeadItems } from "@/server/leads/items";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function contactOfLead(organizationId: string, leadId: string): Promise<string | null> {
  const rows = await getDb()
    .select({ contactId: schema.lead.contactId })
    .from(schema.lead)
    .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.id, leadId)))
    .limit(1);
  return rows[0]?.contactId ?? null;
}

/** Historial de servicios/compras del contacto de este trato (más reciente primero). */
export const GET = withPage("pipeline", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const contactId = await contactOfLead(session.organizationId, id);
  if (!contactId) return apiError(404, "not_found", "Trato no encontrado");
  return Response.json({ items: await listLeadItems(session.organizationId, contactId) });
});

const createSchema = z
  .object({
    /** Del Catálogo: el concepto y el precio se copian del artículo. */
    catalogItemId: z.string().min(1).optional(),
    /** Libre: para negocios sin Catálogo, o algo que no está en él. */
    concept: z.string().trim().min(1).max(200).optional(),
    status: z.enum(["interesado", "agendado", "comprado", "cancelado"]).optional(),
    /** Precio en centavos; sin él se usa el del Catálogo (si el servicio viene de ahí). */
    amountCents: z.number().int().min(0).max(1_000_000_000_00).nullable().optional(),
  })
  .strict()
  .refine((v) => v.catalogItemId || v.concept, { message: "Indica un artículo del Catálogo o un concepto" });

export const POST = withCapability("pipeline_edit", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const contactId = await contactOfLead(session.organizationId, id);
  if (!contactId) return apiError(404, "not_found", "Trato no encontrado");
  const res = await addLeadItem(session.organizationId, contactId, body.data);
  if ("error" in res) {
    if (res.error === "catalog_item_not_found") return apiError(422, res.error, "Ese artículo ya no está en el Catálogo");
    return apiError(422, res.error, "Falta el concepto");
  }
  return Response.json({ item: res }, { status: 201 });
});
