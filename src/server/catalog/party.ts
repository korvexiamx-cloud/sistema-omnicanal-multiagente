import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { updateService } from "@/server/agenda/resources";
import { syncLinkedService } from "@/server/catalog/team";

/**
 * Varias personas en una misma cita, definido en el Catálogo (la fuente de verdad de la duración y el precio):
 *  - `extraMinutesPerPerson`: minutos que suma cada persona después de la primera (0 = el grupo no alarga la cita;
 *    igual a la duración = «el doble de gente, el doble de tiempo»);
 *  - `pricePerPerson`: el monto se multiplica por las personas que van.
 * Se guarda en el servicio de agenda ligado al artículo (`agenda_service`), que es lo que usa el agendado.
 */
type ItemParty = { extraMinutesPerPerson: number; pricePerPerson: boolean };

async function linkedService(organizationId: string, itemId: string) {
  const [row] = await getDb()
    .select({
      id: schema.agendaService.id,
      extraMinutesPerPerson: schema.agendaService.extraMinutesPerPerson,
      pricePerPerson: schema.agendaService.pricePerPerson,
    })
    .from(schema.agendaService)
    .where(scoped(schema.agendaService.organizationId, organizationId, eq(schema.agendaService.catalogItemId, itemId)))
    .limit(1);
  return row ?? null;
}

export async function getItemParty(organizationId: string, itemId: string): Promise<ItemParty | null> {
  const svc = await linkedService(organizationId, itemId);
  return svc ? { extraMinutesPerPerson: svc.extraMinutesPerPerson, pricePerPerson: svc.pricePerPerson } : null;
}

/** null si el artículo no existe o no se agenda con cita. */
export async function setItemParty(
  organizationId: string,
  itemId: string,
  patch: Partial<ItemParty>
): Promise<ItemParty | null> {
  const [item] = await getDb()
    .select({ id: schema.catalogItem.id, bookable: schema.catalogItem.bookable })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, itemId)))
    .limit(1);
  if (!item?.bookable) return null;
  await syncLinkedService(organizationId, itemId);
  const svc = await linkedService(organizationId, itemId);
  if (!svc) return null;
  await updateService(organizationId, svc.id, patch);
  return getItemParty(organizationId, itemId);
}
