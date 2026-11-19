import { rm } from "node:fs/promises";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { MediaError, prepareMedia } from "@/server/catalog/media";
import { mediaFilePath, saveMediaFile } from "@/server/whatsapp/media";

/**
 * Fotos y videos de una ubicación (salón, sucursal, sala…). Reutiliza la
 * validación por BYTES y la compresión de video del Catálogo, y el mismo
 * almacenamiento (`MEDIA_DIR`). El primero es el principal.
 */

const MAX_LOCATION_MEDIA = 12;
export { MediaError, prepareMedia };

const t = schema.agendaLocationMedia;
type LocationMediaRow = typeof t.$inferSelect;

export type LocationMediaDto = {
  id: string;
  kind: "image" | "video";
  mime: string;
  position: number;
  /** Ruta autenticada del archivo. */
  url: string;
};

export const toLocationMediaDto = (locationId: string, r: LocationMediaRow): LocationMediaDto => ({
  id: r.id,
  kind: r.kind,
  mime: r.mime,
  position: r.position,
  url: `/api/calendar/locations/${locationId}/media/${r.id}`,
});

export async function listLocationMedia(organizationId: string, locationId: string): Promise<LocationMediaRow[]> {
  return getDb()
    .select()
    .from(t)
    .where(scoped(t.organizationId, organizationId, eq(t.locationId, locationId)))
    .orderBy(asc(t.position), asc(t.createdAt));
}

/** Todas las filas de la organización agrupadas por ubicación (para el agente). */
export async function listLocationMediaByLocation(organizationId: string): Promise<Map<string, LocationMediaRow[]>> {
  const rows = await getDb()
    .select()
    .from(t)
    .where(scoped(t.organizationId, organizationId))
    .orderBy(asc(t.position), asc(t.createdAt));
  const out = new Map<string, LocationMediaRow[]>();
  for (const r of rows) out.set(r.locationId, [...(out.get(r.locationId) ?? []), r]);
  return out;
}

export async function locationExists(organizationId: string, locationId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.agendaLocation.id })
    .from(schema.agendaLocation)
    .where(scoped(schema.agendaLocation.organizationId, organizationId, eq(schema.agendaLocation.id, locationId)))
    .limit(1);
  return rows.length > 0;
}

export async function addLocationMedia(
  organizationId: string,
  locationId: string,
  file: { kind: "image" | "video"; mime: string; data: Buffer }
): Promise<LocationMediaRow> {
  const current = await listLocationMedia(organizationId, locationId);
  if (current.length >= MAX_LOCATION_MEDIA) {
    throw new MediaError(422, "limit", `Una ubicación admite hasta ${MAX_LOCATION_MEDIA} archivos. Quita alguno para agregar otro.`);
  }
  const id = newId("agendaLocationMedia");
  const assetId = `location-media-${id}`;
  await saveMediaFile(organizationId, assetId, file.data);
  const [row] = await getDb()
    .insert(t)
    .values({
      id,
      organizationId,
      locationId,
      kind: file.kind,
      mime: file.mime,
      assetId,
      position: current.length === 0 ? 0 : Math.max(...current.map((r) => r.position)) + 1,
    })
    .returning();
  return row!;
}

export async function removeLocationMedia(organizationId: string, locationId: string, mediaId: string): Promise<boolean> {
  const rows = await getDb()
    .delete(t)
    .where(scoped(t.organizationId, organizationId, eq(t.locationId, locationId), eq(t.id, mediaId)))
    .returning();
  const row = rows[0];
  if (!row) return false;
  // Primero la fila, después el archivo: si falla el borrado queda un huérfano inofensivo.
  await rm(mediaFilePath(organizationId, row.assetId), { force: true }).catch(() => null);
  return true;
}

/** Nuevo orden: `ids` debe ser exactamente el conjunto actual. */
export async function reorderLocationMedia(organizationId: string, locationId: string, ids: string[]): Promise<void> {
  const current = await listLocationMedia(organizationId, locationId);
  const same = ids.length === current.length && new Set(ids).size === ids.length && current.every((r) => ids.includes(r.id));
  if (!same) throw new MediaError(422, "invalid_order", "El orden no coincide con los archivos de la ubicación. Recarga e intenta de nuevo.");
  await getDb().transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.update(t).set({ position: i }).where(and(eq(t.id, id), eq(t.locationId, locationId)));
    }
  });
}
