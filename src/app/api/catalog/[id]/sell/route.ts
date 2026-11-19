import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { listCatalogItemSales, sellCatalogItem } from "@/server/catalog/sell";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Últimas ventas/asignaciones registradas de este artículo (para mostrar "vendido a…"). */
export const GET = withPage("catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const sales = await listCatalogItemSales({
    organizationId: session.organizationId,
    catalogItemId: id,
  });
  return Response.json({ sales });
});

const sellSchema = z.object({
  contactId: z.string().trim().min(1),
  notes: z.string().trim().max(500).optional(),
});

export const POST = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, sellSchema);
  if (!body.ok) return body.response;

  const result = await sellCatalogItem({
    organizationId: session.organizationId,
    catalogItemId: id,
    contactId: body.data.contactId,
    soldByUserId: session.userId,
    notes: body.data.notes,
  });

  if (!result.ok) {
    if (result.code === "item_not_found") {
      return apiError(404, "not_found", "Artículo no encontrado");
    }
    if (result.code === "contact_not_found") {
      return apiError(404, "contact_not_found", "Contacto no encontrado");
    }
    return apiError(409, "sin_stock", "Sin cupos/stock disponible para este artículo");
  }

  return Response.json({ sale: result.sale, item: result.item }, { status: 201 });
});
