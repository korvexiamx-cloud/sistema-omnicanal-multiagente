import { and, asc, desc, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { contactPhotoUrl } from "@/lib/contact-photo";
import type { TagBoardData } from "@/lib/tag-board";
import { listTags, setContactTags } from "@/server/tags/service";

/** Tope de tarjetas por columna: el tablero es para clasificar, la lista completa vive en Contactos. */
const TAG_BOARD_COLUMN_LIMIT = 60;

/** Columnas = etiquetas (+ «Sin etiqueta»); tarjetas = contactos. Un contacto con 2 etiquetas sale en 2 columnas. */
export async function loadTagBoard(organizationId: string): Promise<TagBoardData> {
  const db = getDb();
  const tags = await listTags(organizationId);

  const contactSelect = {
    id: schema.contact.id,
    name: schema.contact.name,
    phone: schema.contact.phone,
    photoPath: schema.contact.photoPath,
    photoUpdatedAt: schema.contact.photoUpdatedAt,
  };

  const columns: Record<string, string[]> = {};
  const contacts: TagBoardData["contacts"] = {};
  const remember = (c: {
    id: string;
    name: string;
    phone: string | null;
    photoPath: string | null;
    photoUpdatedAt: Date | null;
  }) => {
    contacts[c.id] ??= {
      id: c.id,
      name: c.name,
      phone: c.phone,
      photoUrl: contactPhotoUrl({ id: c.id, photoPath: c.photoPath, photoUpdatedAt: c.photoUpdatedAt }),
    };
  };

  // Una consulta por etiqueta con tope: baratas (índice por tag_id) y el tope es por columna, no global.
  for (const t of tags) {
    const rows = await db
      .select(contactSelect)
      .from(schema.contactTag)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.contactTag.contactId))
      .where(
        and(
          eq(schema.contactTag.tagId, t.id),
          eq(schema.contact.organizationId, organizationId),
          isNull(schema.contact.archivedAt)
        )
      )
      .orderBy(desc(schema.contactTag.createdAt))
      .limit(TAG_BOARD_COLUMN_LIMIT);
    columns[t.id] = rows.map((r) => {
      remember(r);
      return r.id;
    });
  }

  const untagged = await db
    .select(contactSelect)
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        isNull(schema.contact.archivedAt),
        notExists(
          db
            .select({ one: sql`1` })
            .from(schema.contactTag)
            .where(eq(schema.contactTag.contactId, schema.contact.id))
        )
      )
    )
    .orderBy(desc(schema.contact.updatedAt))
    .limit(TAG_BOARD_COLUMN_LIMIT);
  columns.none = untagged.map((r) => {
    remember(r);
    return r.id;
  });

  const totalRows = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        isNull(schema.contact.archivedAt),
        notExists(
          db
            .select({ one: sql`1` })
            .from(schema.contactTag)
            .where(eq(schema.contactTag.contactId, schema.contact.id))
        )
      )
    );

  return { tags, columns, contacts, untaggedTotal: totalRows[0]?.total ?? 0, limit: TAG_BOARD_COLUMN_LIMIT };
}

/**
 * Mueve un contacto de una columna a otra: quita `fromTagId` y pone `toTagId`, sin tocar sus otras etiquetas.
 * `null` = «Sin etiqueta» (quitar sin poner, o poner sin quitar). Devuelve las etiquetas resultantes, o null si el
 * contacto no es de la organización.
 */
export async function moveContactBetweenTags(
  organizationId: string,
  input: { contactId: string; fromTagId: string | null; toTagId: string | null }
): Promise<{ id: string; name: string; color: string }[] | null> {
  const db = getDb();
  const current = await db
    .select({ tagId: schema.contactTag.tagId })
    .from(schema.contactTag)
    .innerJoin(schema.tag, eq(schema.tag.id, schema.contactTag.tagId))
    .where(and(eq(schema.contactTag.contactId, input.contactId), eq(schema.tag.organizationId, organizationId)))
    .orderBy(asc(schema.contactTag.createdAt));
  const next = new Set(current.map((c) => c.tagId));
  if (input.fromTagId) next.delete(input.fromTagId);
  if (input.toTagId) next.add(input.toTagId);
  return setContactTags(organizationId, input.contactId, [...next]);
}

/** ¿Alguna de estas etiquetas es de la organización? (la ruta valida los ids antes de mover). */
export async function tagsBelongToOrg(organizationId: string, tagIds: string[]): Promise<boolean> {
  if (tagIds.length === 0) return true;
  const rows = await getDb()
    .select({ id: schema.tag.id })
    .from(schema.tag)
    .where(scoped(schema.tag.organizationId, organizationId, inArray(schema.tag.id, tagIds)));
  return rows.length === new Set(tagIds).size;
}
