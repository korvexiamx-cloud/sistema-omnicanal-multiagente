import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { LeadItemDto, LeadItemStatus } from "@/lib/types";

/**
 * Historial de servicios / compras de un contacto (`lead_item`). El contacto tiene UN trato; esto es la lista que
 * cuelga de él. Con cita, el estado se deriva de la cita al leer: no hay nada que sincronizar.
 */

type Row = {
  id: string;
  concept: string;
  status: LeadItemStatus;
  source: "manual" | "cita";
  catalogItemId: string | null;
  bookingId: string | null;
  amountCents: number | null;
  currency: string | null;
  occurredAt: Date;
  bookingStatus: "agendada" | "realizada" | "no_show" | "cancelada" | null;
};

/** El estado que se muestra: el de la cita si la hay, si no el capturado. */
export function effectiveStatus(row: Pick<Row, "status" | "bookingStatus">): LeadItemStatus {
  switch (row.bookingStatus) {
    case "agendada":
      return "agendado";
    case "realizada":
      return "comprado";
    case "cancelada":
    case "no_show":
      return "cancelado";
    default:
      return row.status;
  }
}

function toDto(r: Row): LeadItemDto {
  return {
    id: r.id,
    concept: r.concept,
    status: effectiveStatus(r),
    source: r.source,
    catalogItemId: r.catalogItemId,
    bookingId: r.bookingId,
    amountCents: r.amountCents,
    currency: r.currency,
    occurredAt: r.occurredAt.toISOString(),
  };
}

/** Perezoso a propósito: leer `schema.*` al cargar el módulo rompe a quien lo importa con un `schema` simulado. */
const columns = () => ({
  id: schema.leadItem.id,
  concept: schema.leadItem.concept,
  status: schema.leadItem.status,
  source: schema.leadItem.source,
  catalogItemId: schema.leadItem.catalogItemId,
  bookingId: schema.leadItem.bookingId,
  amountCents: schema.leadItem.amountCents,
  currency: schema.leadItem.currency,
  occurredAt: schema.leadItem.occurredAt,
  bookingStatus: schema.booking.status,
  contactId: schema.leadItem.contactId,
});

/** El historial de un contacto, del más reciente al más antiguo. */
export async function listLeadItems(organizationId: string, contactId: string): Promise<LeadItemDto[]> {
  const rows = await getDb()
    .select(columns())
    .from(schema.leadItem)
    .leftJoin(schema.booking, eq(schema.booking.id, schema.leadItem.bookingId))
    .where(scoped(schema.leadItem.organizationId, organizationId, eq(schema.leadItem.contactId, contactId)))
    .orderBy(desc(schema.leadItem.occurredAt));
  return rows.map(toDto);
}

/** El concepto vigente de cada contacto (lo que se muestra en la tarjeta): el más reciente que no está cancelado. */
export async function currentConcepts(organizationId: string): Promise<Map<string, string>> {
  const rows = await getDb()
    .select(columns())
    .from(schema.leadItem)
    .leftJoin(schema.booking, eq(schema.booking.id, schema.leadItem.bookingId))
    .where(scoped(schema.leadItem.organizationId, organizationId))
    .orderBy(desc(schema.leadItem.occurredAt));
  const out = new Map<string, string>();
  for (const r of rows) {
    if (out.has(r.contactId) || effectiveStatus(r) === "cancelado") continue;
    out.set(r.contactId, r.concept);
  }
  return out;
}

type AddResult = LeadItemDto | { error: "concept_required" | "catalog_item_not_found" | "contact_not_found" };

/** Agrega a mano un servicio/compra: del Catálogo (`catalogItemId`) o con un concepto libre. */
export async function addLeadItem(
  organizationId: string,
  contactId: string,
  input: {
    catalogItemId?: string | null;
    concept?: string | null;
    status?: LeadItemStatus;
    /** Precio capturado a mano; manda sobre el del Catálogo. Sin él (y sin Catálogo) el servicio queda sin monto. */
    amountCents?: number | null;
  }
): Promise<AddResult> {
  const db = getDb();
  const contact = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
    .limit(1);
  if (!contact[0]) return { error: "contact_not_found" };

  let concept = input.concept?.trim() || "";
  let amountCents: number | null = null;
  let currency: string | null = null;
  const catalogItemId = input.catalogItemId || null;
  if (catalogItemId) {
    const item = await db
      .select({
        name: schema.catalogItem.name,
        priceCents: schema.catalogItem.priceCents,
        offerPriceCents: schema.catalogItem.offerPriceCents,
        currency: schema.catalogItem.currency,
      })
      .from(schema.catalogItem)
      .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, catalogItemId)))
      .limit(1);
    if (!item[0]) return { error: "catalog_item_not_found" };
    concept = item[0].name;
    const { priceCents, offerPriceCents } = item[0];
    amountCents =
      priceCents != null && offerPriceCents != null && offerPriceCents < priceCents ? offerPriceCents : priceCents;
    currency = item[0].currency ?? null;
  }
  if (!concept) return { error: "concept_required" };
  // Lo capturado a mano manda sobre el precio del Catálogo; su moneda es la del negocio (o la del artículo si no se tocó).
  if (input.amountCents !== undefined && input.amountCents !== null) {
    amountCents = input.amountCents;
    const { getBranding } = await import("@/server/branding");
    currency = (await getBranding(organizationId)).currency;
  }

  const id = newId("leadItem");
  const occurredAt = new Date();
  const status = input.status ?? "interesado";
  await db.insert(schema.leadItem).values({
    id,
    organizationId,
    contactId,
    catalogItemId,
    concept: concept.slice(0, 200),
    amountCents,
    currency,
    status,
    source: "manual",
    occurredAt,
  });
  return {
    id,
    concept: concept.slice(0, 200),
    status,
    source: "manual",
    catalogItemId,
    bookingId: null,
    amountCents,
    currency,
    occurredAt: occurredAt.toISOString(),
  };
}

/** Cambia el estado de una fila capturada a mano (las de cita se rigen por la cita). */
export async function setLeadItemStatus(
  organizationId: string,
  contactId: string,
  itemId: string,
  status: LeadItemStatus
): Promise<boolean> {
  const updated = await getDb()
    .update(schema.leadItem)
    .set({ status })
    .where(
      scoped(
        schema.leadItem.organizationId,
        organizationId,
        and(
          eq(schema.leadItem.id, itemId),
          eq(schema.leadItem.contactId, contactId),
          eq(schema.leadItem.source, "manual")
        )
      )
    )
    .returning({ id: schema.leadItem.id });
  return updated.length > 0;
}

/** Quita una fila capturada a mano. */
export async function deleteLeadItem(organizationId: string, contactId: string, itemId: string): Promise<boolean> {
  const deleted = await getDb()
    .delete(schema.leadItem)
    .where(
      scoped(
        schema.leadItem.organizationId,
        organizationId,
        and(
          eq(schema.leadItem.id, itemId),
          eq(schema.leadItem.contactId, contactId),
          eq(schema.leadItem.source, "manual")
        )
      )
    )
    .returning({ id: schema.leadItem.id });
  return deleted.length > 0;
}

/**
 * Registra la cita en el historial: una cita = una fila (único por `booking_id`, así que reintentar es inocuo).
 * Nunca lanza: el historial jamás debe tumbar el agendado.
 */
export async function recordBookingItem(input: {
  organizationId: string;
  contactId: string;
  bookingId: string;
  concept: string;
  catalogItemId: string | null;
  scheduledAt: Date;
  amountCents: number | null;
  currency: string | null;
}): Promise<void> {
  try {
    await getDb()
      .insert(schema.leadItem)
      .values({
        id: newId("leadItem"),
        organizationId: input.organizationId,
        contactId: input.contactId,
        bookingId: input.bookingId,
        catalogItemId: input.catalogItemId,
        concept: input.concept.slice(0, 200),
        amountCents: input.amountCents,
        currency: input.currency,
        status: "agendado",
        source: "cita",
        occurredAt: input.scheduledAt,
      })
      .onConflictDoNothing({ target: schema.leadItem.bookingId });
  } catch (err) {
    console.error(`[historial] no se pudo registrar la cita: ${err}`);
  }
}
