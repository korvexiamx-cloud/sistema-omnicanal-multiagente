import { effectivePriceCents } from "@/lib/catalog-offer";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

type SellResult =
  | { ok: true; sale: typeof schema.catalogItemSale.$inferSelect; item: typeof schema.catalogItem.$inferSelect }
  | { ok: false; code: "item_not_found" | "contact_not_found" | "sin_stock" };

/**
 * Vender/asignar manualmente un artículo del catálogo a un contacto. Es la
 * ÚNICA puerta que resta `stock` (mismo patrón que `stage-history.ts` para
 * `lead.stage_id`): así cualquier lugar que quiera saber "a quién se le
 * vendió esto" puede confiar en `catalog_item_sale` sin perseguir escrituras
 * sueltas.
 *
 * `stock = NULL` (sin límite, p. ej. un servicio) nunca se descuenta — la
 * venta se registra igual, solo que no hay cupo que agotar. Con NÚMERO, el
 * descuento y el registro pasan en la misma transacción con el guard
 * `stock > 0` en el UPDATE: dos ventas simultáneas del último cupo no pueden
 * ganar las dos.
 */
export async function sellCatalogItem(params: {
  organizationId: string;
  catalogItemId: string;
  contactId: string;
  soldByUserId: string | null;
  notes?: string | null;
}): Promise<SellResult> {
  const db = getDb();

  return db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(schema.catalogItem)
      .where(
        scoped(
          schema.catalogItem.organizationId,
          params.organizationId,
          eq(schema.catalogItem.id, params.catalogItemId)
        )
      )
      .for("update");
    if (!item) return { ok: false, code: "item_not_found" as const };

    const [contact] = await tx
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(
        scoped(
          schema.contact.organizationId,
          params.organizationId,
          eq(schema.contact.id, params.contactId)
        )
      );
    if (!contact) return { ok: false, code: "contact_not_found" as const };

    let updatedItem = item;
    if (item.stock != null) {
      const [decremented] = await tx
        .update(schema.catalogItem)
        .set({ stock: sql`${schema.catalogItem.stock} - 1`, updatedAt: new Date() })
        .where(
          and(
            eq(schema.catalogItem.id, item.id),
            sql`${schema.catalogItem.stock} > 0`
          )
        )
        .returning();
      if (!decremented) return { ok: false, code: "sin_stock" as const };
      updatedItem = decremented;
    }

    const [sale] = await tx
      .insert(schema.catalogItemSale)
      .values({
        id: newId("catalogItemSale"),
        organizationId: params.organizationId,
        catalogItemId: item.id,
        itemName: item.name,
        // La venta se registra al precio que de verdad se cobró (oferta si la había).
        priceCents: effectivePriceCents(item),
        currency: item.currency,
        contactId: params.contactId,
        soldByUserId: params.soldByUserId,
        notes: params.notes?.trim() || null,
      })
      .returning();
    if (!sale) throw new Error("No se pudo registrar la venta");

    return { ok: true, sale, item: updatedItem };
  });
}

export async function listCatalogItemSales(params: {
  organizationId: string;
  catalogItemId: string;
}) {
  const db = getDb();
  return db
    .select({
      id: schema.catalogItemSale.id,
      contactId: schema.catalogItemSale.contactId,
      contactName: schema.contact.name,
      soldAt: schema.catalogItemSale.soldAt,
      notes: schema.catalogItemSale.notes,
    })
    .from(schema.catalogItemSale)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.catalogItemSale.contactId))
    .where(
      scoped(
        schema.catalogItemSale.organizationId,
        params.organizationId,
        eq(schema.catalogItemSale.catalogItemId, params.catalogItemId)
      )
    )
    .orderBy(sql`${schema.catalogItemSale.soldAt} desc`)
    .limit(20);
}
