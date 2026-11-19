import { and, asc, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { CATALOG_KINDS, cleanAttributes } from "@/lib/catalog-kinds";
import { offerError } from "@/lib/catalog-offer";
import { CURRENCIES, MAX_PRICE_CENTS } from "@/lib/money";
import { checkCatalogAttributes } from "@/server/catalog/attributes";

import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { syncLinkedServiceSafe } from "@/server/catalog/team";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";

export const dynamic = "force-dynamic";

/** Ventana en la que un mismo nombre se toma como la misma petición repetida. */
const DUPLICATE_WINDOW_MS = 15_000;

export const GET = withPage("catalog", async (session) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const db = getDb();
  const items = await db
    .select()
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, session.organizationId))
    .orderBy(asc(schema.catalogItem.createdAt));
  return Response.json({ items });
});

const attributesSchema = z
  .record(z.string().max(80), z.union([z.string().max(2000), z.number(), z.null()]))
  .refine((r) => Object.keys(r).length <= 80, "Demasiados campos");

const createSchema = z.object({
  kind: z.enum(CATALOG_KINDS).optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(100).optional(),
  priceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).optional(),
  /** Precio de oferta, opcional: debe ser menor a `priceCents`. */
  offerPriceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).optional(),
  /** IVA que se suma al precio (800 = 8 %, 1600 = 16 %, 0 = sin IVA). */
  taxRateBp: z.number().int().min(0).max(10000).optional(),
  currency: z.enum(CURRENCIES).optional(),
  linkUrl: z.string().trim().url().max(2000).optional(),
  stock: z.number().int().min(0).max(1_000_000).optional(),
  available: z.boolean().optional(),
  /** «Se agenda con cita»: genera su servicio de agenda. */
  bookable: z.boolean().optional(),
  /** «Con videollamada»: la cita sale con su propio enlace de Google Meet. */
  videoCall: z.boolean().optional(),
  invoiceable: z.boolean().optional(),
  attributes: attributesSchema.optional(),
});

export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const offerProblem = offerError(body.data.priceCents ?? null, body.data.offerPriceCents ?? null);
  if (offerProblem) return apiError(400, "invalid_offer", offerProblem);

  const db = getDb();
  let attributes: Record<string, string | number | null> | null = null;
  if (body.data.attributes) {
    const checked = checkCatalogAttributes(body.data.kind ?? "producto", body.data.attributes, null, body.data.currency ?? "MXN");
    if (!checked.ok) return checked.response;
    attributes = cleanAttributes(checked.attributes);
  }
  // Doble clic / reintento: el mismo nombre creado hace segundos es la MISMA petición, no otro artículo. La revisión y el
  // alta van en UNA transacción con un candado por negocio+nombre: dos peticiones simultáneas (el doble clic real) se
  // atienden una tras otra y la segunda ve al artículo recién creado (antes las dos veían «no hay» y se creaban ambos).
  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`catalog:${session.organizationId}:${body.data.name.toLowerCase()}`}))`
    );
    const recent = await tx
      .select()
      .from(schema.catalogItem)
      .where(
        scoped(
          schema.catalogItem.organizationId,
          session.organizationId,
          and(
            sql`lower(${schema.catalogItem.name}) = ${body.data.name.toLowerCase()}`,
            gt(schema.catalogItem.createdAt, new Date(Date.now() - DUPLICATE_WINDOW_MS))
          )
        )
      )
      .limit(1);
    if (recent[0]) return { duplicate: recent[0] };
    const rows = await tx
      .insert(schema.catalogItem)
      .values({
        id: newId("catalogItem"),
        organizationId: session.organizationId,
        kind: body.data.kind ?? "producto",
        name: body.data.name,
        description: body.data.description ?? null,
        category: body.data.category ?? null,
        priceCents: body.data.priceCents ?? null,
        offerPriceCents: body.data.offerPriceCents ?? null,
        taxRateBp: body.data.taxRateBp ?? null,
        currency: body.data.currency ?? "MXN",
        linkUrl: body.data.linkUrl ?? null,
        stock: body.data.stock ?? null,
        available: body.data.available ?? true,
        bookable: body.data.bookable ?? false,
        videoCall: body.data.videoCall ?? false,
        invoiceable: body.data.invoiceable ?? true,
        attributes: attributes && Object.keys(attributes).length > 0 ? attributes : null,
      })
      .returning();
    return { created: rows };
  });
  if (result.duplicate) return Response.json({ item: result.duplicate, duplicate: true }, { status: 200 });
  const inserted = result.created ?? [];
  if (!inserted[0]) return apiError(500, "internal", "No se pudo crear");
  // El artículo ya quedó guardado; si su servicio de agenda no se alcanzó a sincronizar se avisa (no se calla).
  const sync = inserted[0].bookable ? await syncLinkedServiceSafe(session.organizationId, inserted[0].id) : { ok: true };
  return Response.json(
    {
      item: inserted[0],
      ...(sync.ok ? {} : { warning: "El artículo se guardó, pero no se pudo preparar su servicio de agenda. Vuelve a guardarlo para reintentar." }),
    },
    { status: 201 }
  );
});
