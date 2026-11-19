import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { TagDto, TagLite } from "@/lib/tags";

/** Todas las etiquetas de la organización, con cuántos contactos tiene cada una. */
export async function listTags(organizationId: string): Promise<TagDto[]> {
  const db = getDb();
  const rows = await db
    .select({
      tag: schema.tag,
      contactCount: sql<number>`(select count(*)::int from contact_tag ct where ct.tag_id = "tag"."id")`,
    })
    .from(schema.tag)
    .where(scoped(schema.tag.organizationId, organizationId))
    .orderBy(asc(sql`lower(${schema.tag.name})`));
  return rows.map((r) => ({
    id: r.tag.id,
    name: r.tag.name,
    color: r.tag.color,
    contactCount: r.contactCount,
    createdAt: r.tag.createdAt.toISOString(),
  }));
}

/** `duplicate` = ya existe una etiqueta con ese nombre (sin distinguir mayúsculas). */
export async function createTag(
  organizationId: string,
  input: { name: string; color: string }
): Promise<TagDto | "duplicate"> {
  const db = getDb();
  const dup = await db
    .select({ id: schema.tag.id })
    .from(schema.tag)
    .where(
      scoped(
        schema.tag.organizationId,
        organizationId,
        sql`lower(${schema.tag.name}) = lower(${input.name})`
      )
    )
    .limit(1);
  if (dup[0]) return "duplicate";
  const [row] = await db
    .insert(schema.tag)
    .values({ id: newId("tag"), organizationId, name: input.name, color: input.color })
    .returning();
  return {
    id: row!.id,
    name: row!.name,
    color: row!.color,
    contactCount: 0,
    createdAt: row!.createdAt.toISOString(),
  };
}

export async function updateTag(
  organizationId: string,
  id: string,
  patch: { name?: string; color?: string }
): Promise<"ok" | "not_found" | "duplicate"> {
  const db = getDb();
  if (patch.name) {
    const dup = await db
      .select({ id: schema.tag.id })
      .from(schema.tag)
      .where(
        scoped(
          schema.tag.organizationId,
          organizationId,
          sql`lower(${schema.tag.name}) = lower(${patch.name})`,
          sql`${schema.tag.id} <> ${id}`
        )
      )
      .limit(1);
    if (dup[0]) return "duplicate";
  }
  const updated = await db
    .update(schema.tag)
    .set(patch)
    .where(and(eq(schema.tag.id, id), eq(schema.tag.organizationId, organizationId)))
    .returning({ id: schema.tag.id });
  return updated[0] ? "ok" : "not_found";
}

export async function deleteTag(organizationId: string, id: string): Promise<boolean> {
  const db = getDb();
  const deleted = await db
    .delete(schema.tag)
    .where(and(eq(schema.tag.id, id), eq(schema.tag.organizationId, organizationId)))
    .returning({ id: schema.tag.id });
  return Boolean(deleted[0]);
}

export async function listContactTags(
  organizationId: string,
  contactId: string
): Promise<TagLite[]> {
  const db = getDb();
  return db
    .select({ id: schema.tag.id, name: schema.tag.name, color: schema.tag.color })
    .from(schema.contactTag)
    .innerJoin(schema.tag, eq(schema.tag.id, schema.contactTag.tagId))
    .where(
      and(
        eq(schema.contactTag.contactId, contactId),
        eq(schema.tag.organizationId, organizationId)
      )
    )
    .orderBy(asc(sql`lower(${schema.tag.name})`));
}

/**
 * Deja al contacto con EXACTAMENTE estas etiquetas. Ignora ids que no sean de
 * esta organización; devuelve null si el contacto no es de ella.
 */
export async function setContactTags(
  organizationId: string,
  contactId: string,
  tagIds: string[]
): Promise<TagLite[] | null> {
  const db = getDb();
  const contact = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      and(eq(schema.contact.id, contactId), eq(schema.contact.organizationId, organizationId))
    )
    .limit(1);
  if (!contact[0]) return null;

  const valid = tagIds.length
    ? await db
        .select({ id: schema.tag.id })
        .from(schema.tag)
        .where(scoped(schema.tag.organizationId, organizationId, inArray(schema.tag.id, tagIds)))
    : [];
  const ids = valid.map((v) => v.id);

  await db.transaction(async (tx) => {
    await tx.delete(schema.contactTag).where(eq(schema.contactTag.contactId, contactId));
    if (ids.length) {
      await tx
        .insert(schema.contactTag)
        .values(ids.map((tagId) => ({ contactId, tagId })))
        .onConflictDoNothing();
    }
  });
  return listContactTags(organizationId, contactId);
}
