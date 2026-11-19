import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  fieldsSchema,
  STARTER_TEMPLATES,
  validateValues,
  type EntryStatus,
  type EntryValues,
  type FieldDef,
  type TemplateInput,
} from "@/lib/report-forms";

export class FormError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: string[]
  ) {
    super(message);
    this.name = "FormError";
  }
}

export type TemplateDto = {
  id: string;
  name: string;
  description: string | null;
  fields: FieldDef[];
  active: boolean;
  updatedAt: string;
};

export type EntryContact = { id: string; name: string; phone: string | null };

export type EntryDto = {
  id: string;
  number: number;
  folio: string;
  templateId: string | null;
  templateName: string;
  fields: FieldDef[];
  values: EntryValues;
  title: string | null;
  contact: EntryContact | null;
  status: EntryStatus;
  authorUserId: string | null;
  authorName: string;
  createdAt: string;
  updatedAt: string;
};

export const folioOf = (n: number) => `INF-${String(n).padStart(4, "0")}`;

/** Los campos se guardan como JSON: aquí se vuelven a validar al leerlos (un dato viejo o a mano no rompe la pantalla). */
function parseFields(raw: unknown): FieldDef[] {
  const r = fieldsSchema.safeParse(raw);
  return r.success ? r.data : [];
}

type TemplateRow = typeof schema.reportTemplate.$inferSelect;
type EntryRow = typeof schema.reportEntry.$inferSelect;

function toTemplate(r: TemplateRow): TemplateDto {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    fields: parseFields(r.fields),
    active: r.active,
    updatedAt: r.updatedAt.toISOString(),
  };
}

function toEntry(r: EntryRow, contact: EntryContact | null): EntryDto {
  return {
    id: r.id,
    number: r.number,
    folio: folioOf(r.number),
    templateId: r.templateId,
    templateName: r.templateName,
    fields: parseFields(r.fields),
    values: (r.values ?? {}) as EntryValues,
    title: r.title,
    contact,
    status: r.status,
    authorUserId: r.authorUserId,
    authorName: r.authorName,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function isUnique(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code ?? (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  return String(code ?? "").startsWith("23505");
}

/* ---------------------------------- Formatos ---------------------------------- */

export async function listTemplates(organizationId: string, opts?: { onlyActive?: boolean }): Promise<TemplateDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.reportTemplate)
    .where(
      scoped(
        schema.reportTemplate.organizationId,
        organizationId,
        opts?.onlyActive ? eq(schema.reportTemplate.active, true) : undefined
      )
    )
    .orderBy(schema.reportTemplate.name);
  return rows.map(toTemplate);
}

async function getTemplate(organizationId: string, id: string): Promise<TemplateDto | null> {
  const rows = await getDb()
    .select()
    .from(schema.reportTemplate)
    .where(scoped(schema.reportTemplate.organizationId, organizationId, eq(schema.reportTemplate.id, id)))
    .limit(1);
  return rows[0] ? toTemplate(rows[0]) : null;
}

export async function createTemplate(organizationId: string, userId: string, input: TemplateInput): Promise<TemplateDto> {
  const [row] = await getDb()
    .insert(schema.reportTemplate)
    .values({
      id: newId("reportTemplate"),
      organizationId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      fields: input.fields,
      active: input.active ?? true,
      createdByUserId: userId,
    })
    .returning();
  return toTemplate(row!);
}

export async function updateTemplate(
  organizationId: string,
  id: string,
  patch: Partial<TemplateInput>
): Promise<TemplateDto | null> {
  const set: Partial<typeof schema.reportTemplate.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.description !== undefined) set.description = patch.description?.trim() || null;
  if (patch.fields !== undefined) set.fields = patch.fields;
  if (patch.active !== undefined) set.active = patch.active;
  const rows = await getDb()
    .update(schema.reportTemplate)
    .set(set)
    .where(scoped(schema.reportTemplate.organizationId, organizationId, eq(schema.reportTemplate.id, id)))
    .returning();
  return rows[0] ? toTemplate(rows[0]) : null;
}

/** Los informes ya llenados se conservan: llevan su propia copia de los campos. */
export async function deleteTemplate(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.reportTemplate)
    .where(scoped(schema.reportTemplate.organizationId, organizationId, eq(schema.reportTemplate.id, id)))
    .returning({ id: schema.reportTemplate.id });
  return rows.length > 0;
}

/** Agrega los formatos sugeridos que el negocio todavía no tiene (por nombre). */
export async function addStarterTemplates(organizationId: string, userId: string): Promise<TemplateDto[]> {
  const have = new Set((await listTemplates(organizationId)).map((t) => t.name.toLowerCase()));
  const created: TemplateDto[] = [];
  for (const t of STARTER_TEMPLATES) {
    if (have.has(t.name.toLowerCase())) continue;
    created.push(await createTemplate(organizationId, userId, { name: t.name, description: t.description, fields: t.fields }));
  }
  return created;
}

/* ---------------------------------- Informes ---------------------------------- */

async function contactMap(organizationId: string, ids: string[]): Promise<Map<string, EntryContact>> {
  const out = new Map<string, EntryContact>();
  if (ids.length === 0) return out;
  const rows = await getDb()
    .select({ id: schema.contact.id, name: schema.contact.name, phone: schema.contact.phone })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, inArray(schema.contact.id, ids)));
  for (const r of rows) out.set(r.id, { id: r.id, name: r.name, phone: r.phone });
  return out;
}

async function assertContact(organizationId: string, contactId: string | null | undefined): Promise<string | null> {
  if (!contactId) return null;
  const c = (await contactMap(organizationId, [contactId])).get(contactId);
  if (!c) throw new FormError(422, "El contacto no existe");
  return c.id;
}

export async function searchContacts(organizationId: string, q: string): Promise<EntryContact[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const like = `%${term.replace(/[%_]/g, "")}%`;
  const rows = await getDb()
    .select({ id: schema.contact.id, name: schema.contact.name, phone: schema.contact.phone })
    .from(schema.contact)
    .where(
      scoped(schema.contact.organizationId, organizationId, or(ilike(schema.contact.name, like), ilike(schema.contact.phone, like)))
    )
    .orderBy(schema.contact.name)
    .limit(10);
  return rows;
}

export async function listEntries(
  organizationId: string,
  filters: { contactId?: string; templateId?: string; status?: EntryStatus; q?: string; limit?: number }
): Promise<EntryDto[]> {
  const db = getDb();
  const conds = [
    filters.contactId ? eq(schema.reportEntry.contactId, filters.contactId) : undefined,
    filters.templateId ? eq(schema.reportEntry.templateId, filters.templateId) : undefined,
    filters.status ? eq(schema.reportEntry.status, filters.status) : undefined,
    filters.q
      ? or(
          ilike(schema.reportEntry.title, `%${filters.q.replace(/[%_]/g, "")}%`),
          ilike(schema.reportEntry.templateName, `%${filters.q.replace(/[%_]/g, "")}%`),
          ilike(schema.reportEntry.authorName, `%${filters.q.replace(/[%_]/g, "")}%`)
        )
      : undefined,
  ];
  const rows = await db
    .select()
    .from(schema.reportEntry)
    .where(scoped(schema.reportEntry.organizationId, organizationId, ...conds))
    .orderBy(desc(schema.reportEntry.createdAt))
    .limit(Math.min(filters.limit ?? 200, 500));
  const contacts = await contactMap(
    organizationId,
    [...new Set(rows.map((r) => r.contactId).filter((v): v is string => !!v))]
  );
  return rows.map((r) => toEntry(r, r.contactId ? contacts.get(r.contactId) ?? null : null));
}

export async function getEntry(organizationId: string, id: string): Promise<EntryDto | null> {
  const rows = await getDb()
    .select()
    .from(schema.reportEntry)
    .where(scoped(schema.reportEntry.organizationId, organizationId, eq(schema.reportEntry.id, id)))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  const contacts = await contactMap(organizationId, r.contactId ? [r.contactId] : []);
  return toEntry(r, r.contactId ? contacts.get(r.contactId) ?? null : null);
}

export async function createEntry(
  organizationId: string,
  author: { userId: string; name: string },
  input: {
    templateId: string;
    title?: string | null;
    contactId?: string | null;
    values: Record<string, unknown>;
    status: EntryStatus;
  }
): Promise<EntryDto> {
  const template = await getTemplate(organizationId, input.templateId);
  if (!template) throw new FormError(404, "El formato no existe");
  if (!template.active) throw new FormError(422, "Ese formato está desactivado");
  const checked = validateValues(template.fields, input.values, { final: input.status === "final" });
  if (!checked.ok) throw new FormError(422, "Revisa el informe", checked.errors);
  const contactId = await assertContact(organizationId, input.contactId);

  const db = getDb();
  // Consecutivo por organización; si dos informes nacen a la vez, el índice único hace reintentar.
  for (let attempt = 0; attempt < 5; attempt++) {
    const next = await db
      .select({ n: sql<number>`coalesce(max(${schema.reportEntry.number}), 0) + 1` })
      .from(schema.reportEntry)
      .where(eq(schema.reportEntry.organizationId, organizationId));
    const number = Number(next[0]?.n ?? 1);
    try {
      const [row] = await db
        .insert(schema.reportEntry)
        .values({
          id: newId("reportEntry"),
          organizationId,
          number,
          templateId: template.id,
          templateName: template.name,
          fields: template.fields,
          values: checked.values,
          title: input.title?.trim() || null,
          contactId,
          status: input.status,
          authorUserId: author.userId,
          authorName: author.name,
        })
        .returning();
      return (await getEntry(organizationId, row!.id))!;
    } catch (err) {
      if (attempt === 4 || !isUnique(err)) throw err;
    }
  }
  throw new FormError(500, "No se pudo numerar el informe");
}

export async function updateEntry(
  organizationId: string,
  id: string,
  patch: { title?: string | null; contactId?: string | null; values?: Record<string, unknown>; status?: EntryStatus }
): Promise<EntryDto | null> {
  const current = await getEntry(organizationId, id);
  if (!current) return null;
  const status = patch.status ?? current.status;
  const set: Partial<typeof schema.reportEntry.$inferInsert> = { updatedAt: new Date(), status };
  // Siempre se re-valida contra la COPIA de campos del informe: si pasa a final se exigen los obligatorios.
  const rawValues = patch.values ?? (current.values as Record<string, unknown>);
  const checked = validateValues(current.fields, rawValues, { final: status === "final" });
  if (!checked.ok) throw new FormError(422, "Revisa el informe", checked.errors);
  set.values = checked.values;
  if (patch.title !== undefined) set.title = patch.title?.trim() || null;
  if (patch.contactId !== undefined) set.contactId = await assertContact(organizationId, patch.contactId);
  await getDb()
    .update(schema.reportEntry)
    .set(set)
    .where(scoped(schema.reportEntry.organizationId, organizationId, eq(schema.reportEntry.id, id)));
  return getEntry(organizationId, id);
}

export async function deleteEntry(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.reportEntry)
    .where(and(eq(schema.reportEntry.organizationId, organizationId), eq(schema.reportEntry.id, id)))
    .returning({ id: schema.reportEntry.id });
  return rows.length > 0;
}
