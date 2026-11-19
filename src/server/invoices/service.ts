import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { existingInvoiceImages } from "@/server/invoices/images";
import { isOrgMember } from "@/server/team/member-history";
import { parsePaymentInfo, parseReceiptOptions, type PaymentInfo } from "@/lib/receipt-options";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  computeTotals,
  formatInvoiceNumber,
  type InvoiceDocType,
  type InvoiceDto,
  type InvoiceIssuerDto,
  type InvoiceItem,
  type InvoiceProfileDto,
  type InvoiceStatus,
} from "@/lib/invoice";

type ProfileRow = typeof schema.invoiceProfile.$inferSelect;
type InvoiceRow = typeof schema.invoice.$inferSelect;

function issuerOf(p: ProfileRow): InvoiceIssuerDto {
  return {
    businessName: p.businessName,
    legalName: p.legalName,
    taxId: p.taxId,
    address: p.address,
    phone: p.phone,
    email: p.email,
    website: p.website,
    accentColor: p.accentColor,
    paymentInstructions: p.paymentInstructions,
    footerNote: p.footerNote,
    extras: parseReceiptOptions(p.receiptOptions),
  };
}

function profileDto(p: ProfileRow): InvoiceProfileDto {
  return {
    ...issuerOf(p),
    receiptOptions: parseReceiptOptions(p.receiptOptions),
    logoDataUrl: p.logoDataUrl,
    folioPrefix: p.folioPrefix,
    nextFolio: p.nextFolio,
    currency: p.currency,
    defaultTaxRateBp: p.defaultTaxRateBp,
    autoReceiptOnPayment: p.autoReceiptOnPayment,
  };
}

function invoiceDto(r: InvoiceRow): InvoiceDto {
  return {
    id: r.id,
    folio: r.folio,
    number: r.number,
    docType: r.docType,
    status: r.status,
    clientName: r.clientName,
    clientTaxId: r.clientTaxId,
    clientEmail: r.clientEmail,
    clientPhone: r.clientPhone,
    clientAddress: r.clientAddress,
    issueDate: r.issueDate.toISOString(),
    dueDate: r.dueDate?.toISOString() ?? null,
    currency: r.currency,
    items: r.items,
    images: (r.images ?? []).map((i) => ({ assetId: i.assetId })),
    discountCents: r.discountCents,
    taxRateBp: r.taxRateBp,
    subtotalCents: r.subtotalCents,
    taxCents: r.taxCents,
    totalCents: r.totalCents,
    paymentMethod: r.paymentMethod,
    notes: r.notes,
    paymentInfo: parsePaymentInfo(r.paymentInfo),
    issuer: r.issuer as InvoiceDto["issuer"],
    contactId: r.contactId,
    responsibleUserId: r.responsibleUserId,
    createdAt: r.createdAt.toISOString(),
  };
}

/** La fila de marca de la organización; se crea vacía la primera vez que se pide. */
async function ensureProfile(organizationId: string): Promise<ProfileRow> {
  const db = getDb();
  await db
    .insert(schema.invoiceProfile)
    .values({ id: newId("invoiceProfile"), organizationId })
    .onConflictDoNothing({ target: schema.invoiceProfile.organizationId });
  const [row] = await db
    .select()
    .from(schema.invoiceProfile)
    .where(scoped(schema.invoiceProfile.organizationId, organizationId));
  return row!;
}

export async function getProfile(organizationId: string): Promise<InvoiceProfileDto> {
  return profileDto(await ensureProfile(organizationId));
}

type ProfileInput = Omit<InvoiceProfileDto, "nextFolio" | "extras" | "receiptOptions"> & {
  /** Opciones del resumen de pago; si no vienen, se conservan las que ya había. */
  receiptOptions?: unknown;
};

export async function saveProfile(
  organizationId: string,
  input: ProfileInput
): Promise<InvoiceProfileDto> {
  await ensureProfile(organizationId);
  const { receiptOptions, ...rest } = input;
  const [row] = await getDb()
    .update(schema.invoiceProfile)
    .set({
      ...rest,
      ...(receiptOptions ? { receiptOptions: parseReceiptOptions(receiptOptions) } : {}),
      updatedAt: new Date(),
    })
    .where(scoped(schema.invoiceProfile.organizationId, organizationId))
    .returning();
  return profileDto(row!);
}

export async function listInvoices(organizationId: string): Promise<InvoiceDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.invoice)
    .where(scoped(schema.invoice.organizationId, organizationId))
    .orderBy(desc(schema.invoice.folio))
    .limit(500);
  return rows.map(invoiceDto);
}

type CreateInvoiceInput = {
  docType: InvoiceDocType;
  status: InvoiceStatus;
  clientName: string;
  clientTaxId: string;
  clientEmail: string;
  clientPhone: string;
  clientAddress: string;
  issueDate: Date;
  dueDate: Date | null;
  currency: string;
  items: InvoiceItem[];
  /** Fotos del documento: ids de archivos ya subidos con `saveInvoiceImage` (los que no existen se ignoran). */
  images?: string[];
  discountCents: number;
  taxRateBp: number;
  paymentMethod: string;
  notes: string;
  createdByUserId: string | null;
  /** Contacto del cliente, para poder mandarle el documento por chat. */
  contactId?: string | null;
  /** Miembro del equipo responsable; se ignora si no es de esta organización. */
  responsibleUserId?: string | null;
  /** Datos del pago (fecha, referencia, abono, quién atendió): opcionales. */
  paymentInfo?: PaymentInfo | null;
};

/**
 * Lo que un documento toma de la organización: solo cuenta el contacto, el responsable, los artículos del Catálogo y
 * las fotos que son de ESTA organización; cualquier otro id se ignora.
 */
async function resolveInvoiceRefs(organizationId: string, input: CreateInvoiceInput) {
  // Solo se liga un contacto de ESTA organización; cualquier otro id se ignora.
  let contactId: string | null = null;
  if (input.contactId) {
    const [c] = await getDb()
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, input.contactId)));
    contactId = c?.id ?? null;
  }
  // Solo se asigna a alguien de ESTA organización; cualquier otro id se ignora.
  let responsibleUserId: string | null = null;
  if (input.responsibleUserId && (await isOrgMember(organizationId, input.responsibleUserId))) {
    responsibleUserId = input.responsibleUserId;
  }
  // Solo cuentan los artículos de ESTA organización y las fotos que de verdad existen en su carpeta.
  const catalogIds = [...new Set(input.items.map((i) => i.catalogItemId).filter((v): v is string => !!v))];
  const ownCatalog = new Set<string>();
  if (catalogIds.length > 0) {
    const rows = await getDb()
      .select({ id: schema.catalogItem.id })
      .from(schema.catalogItem)
      .where(scoped(schema.catalogItem.organizationId, organizationId, inArray(schema.catalogItem.id, catalogIds)));
    for (const r of rows) ownCatalog.add(r.id);
  }
  const items = input.items.map((i) => ({
    description: i.description,
    quantity: i.quantity,
    unitCents: i.unitCents,
    ...(i.catalogItemId && ownCatalog.has(i.catalogItemId) ? { catalogItemId: i.catalogItemId } : {}),
  }));
  const images = await existingInvoiceImages(organizationId, input.images ?? []);
  return { contactId, responsibleUserId, items, images };
}

/**
 * Emite un documento: reserva el folio con un UPDATE ... RETURNING (atómico,
 * dos emisiones simultáneas nunca comparten número) y congela los datos del
 * emisor. Los totales se recalculan aquí, no se confía en el cliente.
 */
export async function createInvoice(
  organizationId: string,
  input: CreateInvoiceInput
): Promise<InvoiceDto> {
  await ensureProfile(organizationId);
  const { contactId, responsibleUserId, items, images } = await resolveInvoiceRefs(organizationId, input);
  return getDb().transaction(async (tx) => {
    const [p] = await tx
      .update(schema.invoiceProfile)
      .set({ nextFolio: sql`${schema.invoiceProfile.nextFolio} + 1` })
      .where(scoped(schema.invoiceProfile.organizationId, organizationId))
      .returning();
    const folio = p!.nextFolio - 1;
    const totals = computeTotals(input.items, input.discountCents, input.taxRateBp);
    const [row] = await tx
      .insert(schema.invoice)
      .values({
        id: newId("invoice"),
        organizationId,
        folio,
        number: formatInvoiceNumber(p!.folioPrefix, folio),
        docType: input.docType,
        status: input.status,
        clientName: input.clientName,
        clientTaxId: input.clientTaxId,
        clientEmail: input.clientEmail,
        clientPhone: input.clientPhone,
        clientAddress: input.clientAddress,
        issueDate: input.issueDate,
        dueDate: input.dueDate,
        currency: input.currency,
        items,
        images,
        discountCents: totals.discountCents,
        taxRateBp: input.taxRateBp,
        subtotalCents: totals.subtotalCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        paymentMethod: input.paymentMethod,
        notes: input.notes,
        issuer: issuerOf(p!),
        paymentInfo: parsePaymentInfo(input.paymentInfo),
        createdByUserId: input.createdByUserId,
        contactId,
        responsibleUserId,
      })
      .returning();
    return invoiceDto(row!);
  });
}

/**
 * Edita un documento ya emitido: cambia lo que la persona capturó y recalcula los totales. El folio, el número y los
 * datos del emisor congelados al emitir se conservan. `null` = no existe.
 */
export async function updateInvoice(
  organizationId: string,
  id: string,
  input: Omit<CreateInvoiceInput, "createdByUserId">
): Promise<InvoiceDto | null> {
  const { contactId, responsibleUserId, items, images } = await resolveInvoiceRefs(organizationId, {
    ...input,
    createdByUserId: null,
  });
  const totals = computeTotals(input.items, input.discountCents, input.taxRateBp);
  const [row] = await getDb()
    .update(schema.invoice)
    .set({
      docType: input.docType,
      status: input.status,
      clientName: input.clientName,
      clientTaxId: input.clientTaxId,
      clientEmail: input.clientEmail,
      clientPhone: input.clientPhone,
      clientAddress: input.clientAddress,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      currency: input.currency,
      items,
      images,
      discountCents: totals.discountCents,
      taxRateBp: input.taxRateBp,
      subtotalCents: totals.subtotalCents,
      taxCents: totals.taxCents,
      totalCents: totals.totalCents,
      paymentMethod: input.paymentMethod,
      notes: input.notes,
      paymentInfo: parsePaymentInfo(input.paymentInfo),
      // Sin el campo (undefined) se conserva el que ya tenía; solo un valor explícito o null lo cambia.
      ...(input.contactId !== undefined ? { contactId } : {}),
      ...(input.responsibleUserId !== undefined ? { responsibleUserId } : {}),
      updatedAt: new Date(),
    })
    .where(scoped(schema.invoice.organizationId, organizationId, eq(schema.invoice.id, id)))
    .returning();
  return row ? invoiceDto(row) : null;
}

/** Cambia (o quita, con null) el miembro responsable de un documento. `undefined` en el resultado = no existe. */
export async function setInvoiceResponsible(
  organizationId: string,
  id: string,
  userId: string | null
): Promise<InvoiceDto | null | "invalid_member"> {
  if (userId && !(await isOrgMember(organizationId, userId))) return "invalid_member";
  const [row] = await getDb()
    .update(schema.invoice)
    .set({ responsibleUserId: userId, updatedAt: new Date() })
    .where(scoped(schema.invoice.organizationId, organizationId, eq(schema.invoice.id, id)))
    .returning();
  return row ? invoiceDto(row) : null;
}

export async function setInvoiceStatus(
  organizationId: string,
  id: string,
  status: InvoiceStatus
): Promise<InvoiceDto | null> {
  const [row] = await getDb()
    .update(schema.invoice)
    .set({ status, updatedAt: new Date() })
    .where(scoped(schema.invoice.organizationId, organizationId, eq(schema.invoice.id, id)))
    .returning();
  return row ? invoiceDto(row) : null;
}

export async function deleteInvoice(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.invoice)
    .where(
      and(
        scoped(schema.invoice.organizationId, organizationId),
        eq(schema.invoice.id, id)
      )
    )
    .returning({ id: schema.invoice.id });
  return rows.length > 0;
}
