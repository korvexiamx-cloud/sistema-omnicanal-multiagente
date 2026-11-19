import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { createService, updateService } from "@/server/agenda/resources";

/**
 * Quién atiende cada artículo del Catálogo (un servicio específico, una
 * modalidad concreta…). La fuente de verdad es el perfil de cada persona
 * (`agenda_professional.service_item_ids`, lo mismo que marca en «Mi perfil»):
 *  - nadie marcó el artículo ⇒ lo atiende todo el equipo (como siempre);
 *  - algunas personas lo marcaron ⇒ solo ellas.
 * De ahí se mantiene al día el servicio de agenda ligado al artículo
 * (`agenda_service.professional_ids`), que es lo que usa el agendado para
 * ofrecer horarios únicamente de quien sí lo hace.
 */

type ItemTeam = {
  professionals: { id: string; name: string; active: boolean }[];
  /** Ids de quienes lo atienden; vacío = todo el equipo. */
  assigned: string[];
};

function ids(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
}

async function loadPros(organizationId: string) {
  const rows = await getDb()
    .select({
      id: schema.agendaProfessional.id,
      name: schema.agendaProfessional.name,
      active: schema.agendaProfessional.active,
      serviceItemIds: schema.agendaProfessional.serviceItemIds,
    })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId))
    .orderBy(schema.agendaProfessional.name);
  return rows.map((r) => ({ id: r.id, name: r.name, active: r.active, items: ids(r.serviceItemIds) }));
}

export async function getItemTeam(organizationId: string, itemId: string): Promise<ItemTeam> {
  const pros = await loadPros(organizationId);
  return {
    professionals: pros.map((p) => ({ id: p.id, name: p.name, active: p.active })),
    assigned: pros.filter((p) => p.items.includes(itemId)).map((p) => p.id),
  };
}

/**
 * Deja el servicio de agenda ligado al artículo al día, según «Se agenda con
 * cita» (`catalog_item.bookable`):
 *  - prendido ⇒ existe un servicio activo con el nombre del artículo y las
 *    personas que lo atienden (la duración sale del campo Duración, siempre);
 *  - apagado ⇒ el servicio se desactiva (no se borra: las citas pasadas lo citan).
 */
export async function syncLinkedService(organizationId: string, itemId: string): Promise<void> {
  const db = getDb();
  const [item] = await db
    .select({
      id: schema.catalogItem.id,
      name: schema.catalogItem.name,
      bookable: schema.catalogItem.bookable,
    })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, itemId)))
    .limit(1);
  if (!item) return;

  const [linked] = await db
    .select({ id: schema.agendaService.id, name: schema.agendaService.name })
    .from(schema.agendaService)
    .where(scoped(schema.agendaService.organizationId, organizationId, eq(schema.agendaService.catalogItemId, itemId)))
    .limit(1);

  if (!item.bookable) {
    if (linked) await updateService(organizationId, linked.id, { active: false });
    return;
  }

  const pros = await loadPros(organizationId);
  const activeAssigned = pros.filter((p) => p.active && p.items.includes(itemId)).map((p) => p.id);

  if (linked) {
    await updateService(organizationId, linked.id, {
      name: item.name,
      professionalIds: activeAssigned,
      active: true,
    });
    return;
  }

  const created = await createService(organizationId, {
    name: item.name,
    catalogItemId: item.id,
    professionalIds: activeAssigned,
  });
  if (created) return;
  // Ya había un servicio con ese nombre (capturado a mano): se liga al artículo.
  const [byName] = await db
    .select({ id: schema.agendaService.id })
    .from(schema.agendaService)
    .where(scoped(schema.agendaService.organizationId, organizationId, eq(schema.agendaService.name, item.name)))
    .limit(1);
  if (byName) {
    await db.update(schema.agendaService).set({ catalogItemId: item.id }).where(eq(schema.agendaService.id, byName.id));
    await updateService(organizationId, byName.id, { professionalIds: activeAssigned, active: true });
  }
}

/**
 * `syncLinkedService` que nunca lanza: si falla lo registra, reintenta una vez
 * y devuelve `ok: false` para que la ruta avise (el artículo ya quedó guardado;
 * lo que no se alcanzó a sincronizar es su servicio de agenda).
 */
export async function syncLinkedServiceSafe(organizationId: string, itemId: string): Promise<{ ok: boolean }> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await syncLinkedService(organizationId, itemId);
      return { ok: true };
    } catch (err) {
      console.error(`[catalogo] no se pudo sincronizar el servicio de agenda del artículo ${itemId} (intento ${attempt}):`, err);
    }
  }
  return { ok: false };
}

/** Define quién atiende el artículo. `null` o lista vacía = todo el equipo. */
export async function setItemTeam(
  organizationId: string,
  itemId: string,
  professionalIds: string[] | null
): Promise<ItemTeam | null> {
  const db = getDb();
  const [item] = await db
    .select({ id: schema.catalogItem.id })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, itemId)))
    .limit(1);
  if (!item) return null;

  const pros = await loadPros(organizationId);
  const valid = new Set(pros.map((p) => p.id));
  const target = new Set((professionalIds ?? []).filter((id) => valid.has(id)));

  for (const p of pros) {
    const has = p.items.includes(itemId);
    const want = target.has(p.id);
    if (has === want) continue;
    const next = want ? [...p.items, itemId] : p.items.filter((i) => i !== itemId);
    await db
      .update(schema.agendaProfessional)
      .set({ serviceItemIds: next })
      .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.id, p.id)));
  }
  await syncLinkedService(organizationId, itemId);
  return getItemTeam(organizationId, itemId);
}

/**
 * Para el agente: por cada artículo que SOLO atienden algunas personas, sus
 * nombres. Un artículo de todo el equipo no aparece (no hay nada que decir).
 */
export async function offeredByMap(organizationId: string): Promise<Map<string, string[]>> {
  const pros = (await loadPros(organizationId)).filter((p) => p.active);
  const out = new Map<string, string[]>();
  for (const p of pros) {
    for (const itemId of p.items) out.set(itemId, [...(out.get(itemId) ?? []), p.name]);
  }
  for (const [itemId, names] of [...out]) {
    if (names.length >= pros.length) out.delete(itemId);
  }
  return out;
}
