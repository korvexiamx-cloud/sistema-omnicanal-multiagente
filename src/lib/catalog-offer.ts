/**
 * Ofertas del catálogo. `priceCents` es el precio ORIGINAL; `offerPriceCents`
 * (opcional) es el de oferta. Una oferta solo está vigente si es menor al
 * original: cualquier otra cosa (vacía, igual, mayor) se trata como "sin
 * oferta", así un dato mal capturado nunca encarece un artículo.
 *
 * TODO lo que cobra o cotiza usa `effectivePriceCents`, para que el cliente
 * pague lo mismo que vio.
 */
type Priced = { priceCents: number | null; offerPriceCents?: number | null };

/** El precio de oferta vigente, o null si no hay oferta válida. */
export function activeOfferCents(item: Priced): number | null {
  const { priceCents: price, offerPriceCents: offer } = item;
  if (price == null || offer == null) return null;
  return offer >= 0 && offer < price ? offer : null;
}

/** Lo que de verdad cuesta hoy: la oferta si hay, si no el precio normal. */
export function effectivePriceCents(item: Priced): number | null {
  return activeOfferCents(item) ?? item.priceCents;
}

/** Porcentaje de descuento (entero), o null si no hay oferta vigente. */
export function offerPercentOff(item: Priced): number | null {
  const offer = activeOfferCents(item);
  if (offer == null || !item.priceCents) return null;
  return Math.max(1, Math.round((1 - offer / item.priceCents) * 100));
}

/**
 * Texto tachado que se ve en CUALQUIER canal: WhatsApp tacha con `~x~`, pero
 * Instagram, Messenger y Telegram mostrarían las virgulillas tal cual, así que
 * se usa el tachado Unicode (U+0336 tras cada carácter).
 */
export function strikeText(text: string): string {
  return [...text].map((ch) => (ch === " " ? ch : `${ch}̶`)).join("");
}

/** Mensaje de error si la oferta no es válida frente al precio; null si está bien. */
export function offerError(price: number | null, offer: number | null): string | null {
  if (offer == null) return null;
  if (price == null) return "Para poner una oferta, primero captura el precio original.";
  if (offer >= price) return "El precio de oferta debe ser menor al precio original.";
  return null;
}
