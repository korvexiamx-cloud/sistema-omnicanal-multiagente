import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { effectivePriceCents } from "@/lib/catalog-offer";
import { sharedQuoteRateBp } from "@/lib/catalog-tax";
import { computeTotals, lineTotalCents, type InvoiceItem } from "@/lib/invoice";
import { formatMoneyCents } from "@/lib/money";
import { createInvoice, getProfile } from "@/server/invoices/service";

type CatalogRow = typeof schema.catalogItem.$inferSelect;

/** Días que una cotización del agente sigue vigente. */
const QUOTE_VALID_DAYS = 15;

function norm(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Artículos que se pueden cotizar: disponibles, con cupo y con precio. */
export function quotableItems(catalog: CatalogRow[]): CatalogRow[] {
  return catalog.filter((i) => i.available && i.stock !== 0 && i.priceCents != null);
}

/**
 * Resuelve lo que pidió el modelo contra el catálogo. El precio SIEMPRE sale
 * del catálogo; un nombre que no existe se ignora; si hay varias monedas se
 * conserva la del primer artículo (un documento no mezcla monedas).
 */
export function resolveQuoteLines(
  catalog: CatalogRow[],
  requested: { name: string; quantity?: number }[]
): { items: InvoiceItem[]; currency: string } | null {
  const pool = quotableItems(catalog);
  const lines: InvoiceItem[] = [];
  let currency: string | null = null;
  for (const r of requested) {
    const key = norm(r.name);
    const item = pool.find((i) => norm(i.name) === key) ?? pool.find((i) => norm(i.name).includes(key) && key.length >= 4);
    if (!item) continue;
    const cur = item.currency || "MXN";
    currency ??= cur;
    if (cur !== currency) continue;
    const qty = r.quantity && r.quantity > 0 ? r.quantity : 1;
    const existing = lines.find((l) => l.description === item.name);
    if (existing) existing.quantity += qty;
    else lines.push({ description: item.name, quantity: qty, unitCents: effectivePriceCents(item)!, catalogItemId: item.id });
  }
  return lines.length > 0 && currency ? { items: lines, currency } : null;
}

export function renderQuoteText(input: {
  number: string;
  businessName: string;
  items: InvoiceItem[];
  currency: string;
  taxRateBp: number;
  dueDate: Date | null;
  paymentInstructions: string;
  intro?: string;
}): string {
  const money = (c: number) => formatMoneyCents(c, input.currency) ?? String(c / 100);
  const t = computeTotals(input.items, 0, input.taxRateBp);
  const rows = input.items.map(
    (i) => `• ${i.quantity} × ${i.description} — ${money(lineTotalCents(i))}`
  );
  return [
    input.intro?.trim(),
    `*Cotización ${input.number}* — ${input.businessName}`,
    ...rows,
    `Subtotal: ${money(t.subtotalCents)}`,
    ...(input.taxRateBp > 0 ? [`IVA (${input.taxRateBp / 100}%): ${money(t.taxCents)}`] : []),
    `*Total: ${money(t.totalCents)}*`,
    input.dueDate ? `Vigente hasta el ${input.dueDate.toLocaleDateString("es-MX")}.` : "",
    input.paymentInstructions.trim()
      ? `Para pagar:\n${input.paymentInstructions.trim()}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Emite la cotización del agente a nombre del contacto de la conversación y
 * devuelve el texto listo para mandar. `persist: false` (conversación de
 * prueba) arma el mismo texto sin gastar folio ni dejar un documento.
 */
export async function issueAgentQuote(input: {
  organizationId: string;
  contactId: string;
  catalog: CatalogRow[];
  requested: { name: string; quantity?: number }[];
  intro?: string;
  persist: boolean;
  /** Quien atiende la conversación (si la hay): queda como responsable de la cotización. */
  responsibleUserId?: string | null;
}): Promise<{ text: string; number: string } | null> {
  const lines = resolveQuoteLines(input.catalog, input.requested);
  if (!lines) return null;
  const [contact] = await getDb()
    .select({ id: schema.contact.id, name: schema.contact.name, phone: schema.contact.phone })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)));
  if (!contact) return null;

  const profile = await getProfile(input.organizationId);
  const issue = new Date();
  const due = new Date(issue.getTime() + QUOTE_VALID_DAYS * 86_400_000);
  // El IVA que comparten los artículos cotizados (cada uno trae el suyo); si
  // alguno no lo definió o difieren, el del Facturador, como antes.
  const quoted = lines.items
    .map((l) => input.catalog.find((c) => c.name === l.description))
    .filter((c): c is CatalogRow => !!c);
  const taxRateBp = sharedQuoteRateBp(quoted, profile.defaultTaxRateBp);

  let number = "PRUEBA";
  if (input.persist) {
    const inv = await createInvoice(input.organizationId, {
      docType: "cotizacion",
      status: "pendiente",
      clientName: contact.name,
      clientTaxId: "",
      clientEmail: "",
      clientPhone: contact.phone ?? "",
      clientAddress: "",
      issueDate: issue,
      dueDate: due,
      currency: lines.currency,
      items: lines.items,
      discountCents: 0,
      taxRateBp,
      paymentMethod: "",
      notes: "Cotización generada por el agente de IA.",
      createdByUserId: null,
      contactId: contact.id,
      responsibleUserId: input.responsibleUserId ?? null,
    });
    number = inv.number;
  }
  return {
    number,
    text: renderQuoteText({
      number,
      businessName: profile.businessName,
      items: lines.items,
      currency: lines.currency,
      taxRateBp,
      dueDate: due,
      paymentInstructions: profile.paymentInstructions,
      intro: input.intro,
    }),
  };
}
