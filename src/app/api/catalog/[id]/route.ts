import { rm } from "node:fs/promises";
import { logAudit } from "@/server/audit/log";
import { listMedia } from "@/server/catalog/media";
import { mediaFilePath } from "@/server/whatsapp/media";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { CATALOG_KINDS, cleanAttributes } from "@/lib/catalog-kinds";
import { offerError } from "@/lib/catalog-offer";
import { CURRENCIES, MAX_PRICE_CENTS } from "@/lib/money";
import { checkCatalogAttributes } from "@/server/catalog/attributes";

import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { syncLinkedServiceSafe } from "@/server/catalog/team";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  kind: z.enum(CATALOG_KINDS).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  priceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable().optional(),
  /** null = quitar la oferta. */
  offerPriceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable().optional(),
  /** IVA que se suma (800 = 8 %, 1600 = 16 %); 0 = sin IVA; null = sin definir. */
  taxRateBp: z.number().int().min(0).max(10000).nullable().optional(),
  currency: z.enum(CURRENCIES).optional(),
  linkUrl: z.string().trim().url().max(2000).nullable().optional(),
  stock: z.number().int().min(0).max(1_000_000).nullable().optional(),
  available: z.boolean().optional(),
  /** «Se agenda con cita». */
  bookable: z.boolean().optional(),
  /** «Con videollamada»: la cita sale con su propio enlace de Google Meet. */
  videoCall: z.boolean().optional(),
  invoiceable: z.boolean().optional(),
  attributes: z
    .record(z.string().max(80), z.union([z.string().max(2000), z.number(), z.null()]))
    .refine((r) => Object.keys(r).length <= 80, "Demasiados campos")
    .nullable()
    .optional(),
});

export const PATCH = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  // Si cambia el precio o la oferta, el par RESULTANTE tiene que ser válido
  // (la oferta siempre menor al precio original).
  if (body.data.priceCents !== undefined || body.data.offerPriceCents !== undefined) {
    const [current] = await db
      .select({
        priceCents: schema.catalogItem.priceCents,
        offerPriceCents: schema.catalogItem.offerPriceCents,
      })
      .from(schema.catalogItem)
      .where(
        scoped(schema.catalogItem.organizationId, session.organizationId, eq(schema.catalogItem.id, id))
      );
    if (!current) return apiError(404, "not_found", "Artículo no encontrado");
    const price = body.data.priceCents !== undefined ? body.data.priceCents : current.priceCents;
    const offer =
      body.data.offerPriceCents !== undefined ? body.data.offerPriceCents : current.offerPriceCents;
    const offerProblem = offerError(price, offer);
    if (offerProblem) return apiError(400, "invalid_offer", offerProblem);
  }
  // Los campos propios se validan por tipo; lo que ya estaba guardado y no cambió se respeta (texto libre antiguo incluido).
  let attributesPatch: { attributes: Record<string, string | number | null> } | Record<string, never> = {};
  if (body.data.attributes) {
    const [current] = await db
      .select({ kind: schema.catalogItem.kind, attributes: schema.catalogItem.attributes, currency: schema.catalogItem.currency })
      .from(schema.catalogItem)
      .where(scoped(schema.catalogItem.organizationId, session.organizationId, eq(schema.catalogItem.id, id)));
    if (!current) return apiError(404, "not_found", "Artículo no encontrado");
    const checked = checkCatalogAttributes(
      body.data.kind ?? current.kind,
      body.data.attributes,
      current.attributes as Record<string, string | number | null> | null,
      body.data.currency ?? current.currency
    );
    if (!checked.ok) return checked.response;
    // Las claves se guardan siempre limpias («{'motor'}» → «motor»); los campos libres se conservan.
    attributesPatch = { attributes: cleanAttributes(checked.attributes) };
  }
  const updated = await db
    .update(schema.catalogItem)
    .set({
      ...body.data,
      ...attributesPatch,
      updatedAt: new Date(),
    })
    .where(
      scoped(
        schema.catalogItem.organizationId,
        session.organizationId,
        eq(schema.catalogItem.id, id)
      )
    )
    .returning();
  if (!updated[0]) return apiError(404, "not_found", "Artículo no encontrado");
  // El nombre, el equipo y «se agenda» alimentan el servicio de agenda ligado.
  const sync = await syncLinkedServiceSafe(session.organizationId, id);
  return Response.json({
    item: updated[0],
    ...(sync.ok ? {} : { warning: "Se guardó, pero no se pudo actualizar su servicio de agenda. Vuelve a guardar para reintentar." }),
  });
});

export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const db = getDb();
  // Los archivos se borran DESPUÉS del artículo (las filas de multimedia se van en cascada).
  const files = await listMedia(session.organizationId, id);
  // Su servicio de agenda deja de ofrecerse (el artículo se va; las citas pasadas se conservan).
  await db
    .update(schema.agendaService)
    .set({ active: false })
    .where(scoped(schema.agendaService.organizationId, session.organizationId, eq(schema.agendaService.catalogItemId, id)));
  const deleted = await db
    .delete(schema.catalogItem)
    .where(
      scoped(
        schema.catalogItem.organizationId,
        session.organizationId,
        eq(schema.catalogItem.id, id)
      )
    )
    .returning();
  if (!deleted[0]) return apiError(404, "not_found", "Artículo no encontrado");
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "catalog_item.deleted",
    entityType: "catalog_item",
    entityId: id,
    metadata: { name: deleted[0].name },
  });
  await Promise.all(
    files.map((f) => rm(mediaFilePath(session.organizationId, f.assetId), { force: true }).catch(() => null))
  );
  return Response.json({ deleted: true });
});
