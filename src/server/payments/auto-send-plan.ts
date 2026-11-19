import { effectivePriceCents } from "@/lib/catalog-offer";
import { totalWithTaxCents } from "@/lib/catalog-tax";

/**
 * Qué cobrar y por qué concepto en el envío automático del link de pago. Todo lo decide el CÓDIGO con datos del
 * trato (su ficha y su monto) y del catálogo del negocio; nada se inventa y nada depende del giro: las claves de la
 * ficha que se reconocen como «lo que compra» son genéricas (servicio, producto, paquete, plan…).
 *
 * Módulo puro (sin BD ni red): lo usa `auto-send.ts` y las pruebas.
 */

const CONCEPT_KEYS = ["servicio", "producto", "paquete", "plan", "pedido", "concepto", "tratamiento", "curso"];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Lo que el cliente compra, leído de la ficha del trato (primera clave reconocida con texto); null si no hay. */
export function conceptFromFicha(ficha: Record<string, unknown> | null | undefined): string | null {
  if (!ficha) return null;
  const byKey = new Map(Object.entries(ficha).map(([k, v]) => [norm(k), v] as const));
  for (const key of CONCEPT_KEYS) {
    const v = byKey.get(key);
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 120);
  }
  return null;
}

export type CatalogPriceItem = {
  id?: string;
  name: string;
  available: boolean;
  stock: number | null;
  priceCents: number | null;
  offerPriceCents?: number | null;
  taxRateBp?: number | null;
  currency?: string | null;
};

/**
 * Monto a cobrar. Manda el monto que el trato ya trae (lo capturó una persona o el sistema). Si no hay, se usa el
 * precio del artículo del catálogo con ESE nombre (con IVA si lo lleva y con la oferta vigente); si el nombre no
 * coincide con un solo artículo, no se cobra nada: nunca se adivina un precio.
 */
export function resolveChargeCents(input: {
  leadAmountCents: number | null;
  leadCurrency: string | null;
  concept: string | null;
  catalog: CatalogPriceItem[];
  defaultCurrency: string;
}): { amountCents: number; currency: string; catalogItemId?: string } | null {
  if (input.leadAmountCents && input.leadAmountCents > 0) {
    return { amountCents: input.leadAmountCents, currency: input.leadCurrency ?? input.defaultCurrency };
  }
  if (!input.concept) return null;
  const wanted = norm(input.concept);
  const hits = input.catalog.filter((i) => i.available && i.stock !== 0 && norm(i.name) === wanted);
  if (hits.length !== 1) return null;
  const item = hits[0]!;
  const base = effectivePriceCents({
    priceCents: item.priceCents,
    offerPriceCents: item.offerPriceCents ?? null,
  });
  if (!base || base <= 0) return null;
  return {
    amountCents: totalWithTaxCents(base, item),
    currency: item.currency ?? input.defaultCurrency,
    // Solo cuando el monto salió del catálogo: así el pago sabe qué artículo se vendió.
    ...(item.id ? { catalogItemId: item.id } : {}),
  };
}
