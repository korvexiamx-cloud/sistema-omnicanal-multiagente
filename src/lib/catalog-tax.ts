import { effectivePriceCents } from "@/lib/catalog-offer";

/**
 * IVA por artículo del catálogo. `taxRateBp` es lo que se SUMA al precio
 * (800 = 8 %, 1600 = 16 %); 0 o sin definir = el precio ya es el final. El
 * cliente ve "$1,500 + IVA 16% (total $1,740)" y el cobro de Stripe es el
 * TOTAL. Se calcula igual que el Facturador (`Math.round(base * tasa / 10000)`)
 * para que recibo y cobro coincidan al centavo.
 */
type TaxItem = { taxRateBp?: number | null };

export const TAX_RATE_PRESETS = [
  { bp: 0, label: "Sin IVA (precio final)" },
  { bp: 800, label: "+ 8 % IVA (frontera)" },
  { bp: 1600, label: "+ 16 % IVA" },
] as const;

/** La tasa a sumar de este artículo (0 si no tiene o no está definida). */
export function itemRateBp(item: TaxItem): number {
  return Math.max(0, item.taxRateBp ?? 0);
}

/** ¿A este artículo se le suma IVA? */
export function taxActive(item: TaxItem): boolean {
  return itemRateBp(item) > 0;
}

export function ivaCents(baseCents: number, rateBp: number): number {
  return Math.round((baseCents * Math.max(0, rateBp)) / 10000);
}

/** Precio + el IVA del artículo; sin IVA, el mismo precio. */
export function totalWithTaxCents(baseCents: number, item: TaxItem): number {
  return baseCents + ivaCents(baseCents, itemRateBp(item));
}

/** "16%" / "8.5%". */
export function taxPctLabel(rateBp: number): string {
  const p = rateBp / 100;
  return Number.isInteger(p) ? `${p}%` : `${p.toFixed(2).replace(/0+$/, "")}%`;
}

type Sellable = TaxItem & { priceCents: number | null; offerPriceCents?: number | null; available?: boolean };

/**
 * Red de seguridad del cobro: si el modelo manda como monto el precio SIN IVA
 * de un artículo con IVA (lo más probable cuando se le olvida sumarlo), se
 * corrige al total. Solo se corrige si TODO artículo que coincide con ese
 * precio base lleva IVA y comparten la misma tasa; si el monto ya es un total
 * de algún artículo, o coincide con un artículo sin IVA, o hay tasas distintas,
 * se respeta tal cual (no se adivina).
 */
export function snapToTaxTotal(
  amountCents: number,
  items: Sellable[] | undefined
): { amountCents: number; snapped: boolean } {
  if (!items?.length) return { amountCents, snapped: false };
  const live = items.filter((i) => i.available !== false);
  const matches = live.filter((i) => effectivePriceCents(i) === amountCents);
  if (matches.length === 0) return { amountCents, snapped: false };
  if (matches.some((i) => !taxActive(i))) return { amountCents, snapped: false };
  const rates = new Set(matches.map(itemRateBp));
  if (rates.size !== 1) return { amountCents, snapped: false };
  const isSomeTotal = live.some((i) => {
    const base = effectivePriceCents(i);
    return base != null && taxActive(i) && totalWithTaxCents(base, i) === amountCents;
  });
  if (isSomeTotal) return { amountCents, snapped: false };
  return { amountCents: totalWithTaxCents(amountCents, matches[0]!), snapped: true };
}

/**
 * IVA de una cotización con varios artículos: el que comparten TODOS (si todos
 * lo tienen definido); si alguno no lo definió o hay tasas distintas, se usa
 * `fallbackBp` (la del Facturador, como antes).
 */
export function sharedQuoteRateBp(items: TaxItem[], fallbackBp: number): number {
  if (items.length === 0 || items.some((i) => i.taxRateBp == null)) return fallbackBp;
  const rates = new Set(items.map((i) => itemRateBp(i)));
  return rates.size === 1 ? [...rates][0]! : fallbackBp;
}
