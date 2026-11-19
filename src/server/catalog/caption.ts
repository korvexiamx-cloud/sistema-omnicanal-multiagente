import type { schema } from "@/lib/db";
import { firstPaymentCents } from "@/lib/catalog-setup";
import { PRICE_MODE_KEY, PRICE_UNIT_KEY, SETUP_FEE_KEY, catalogSetupFeeCents, catalogFieldMeta, catalogPriceMode, catalogPriceUnit, priceModePrefix, cleanAttributes, humanizeAttrKey, kindMeta as kindMetaOf } from "@/lib/catalog-kinds";
import { describeAttribute, pastInfo } from "@/lib/catalog-attr";
import { activeOfferCents, offerPercentOff, strikeText } from "@/lib/catalog-offer";
import { itemRateBp, taxActive, taxPctLabel, totalWithTaxCents } from "@/lib/catalog-tax";

type CatalogItem = typeof schema.catalogItem.$inferSelect;

/** «{'motor'}» y «motor» son el mismo campo: así se guardan algunas claves de las secciones. */

/**
 * Campos que NO van en la ficha corta: políticas, requisitos legales o datos secundarios que se dan cuando el cliente
 * los pide («¿qué documentos necesito?», «¿cuál es la política de cancelación?»), no en el primer vistazo.
 */
const COMPACT_SKIP = new Set([
  "etiquetas",
  "cobertura",
  "modalidad",
  "no_incluye",
  "documentos",
  "politica_cancelacion",
  "cancelacion",
  "reembolso",
  "devoluciones",
  "anticipo",
  "itinerario",
  "factura",
  "duenos",
  "escrituras",
  "servicios",
  "mantenimiento",
  "contraindicaciones",
  "costos_extra",
  "cargos_extra",
  "sku",
  "opciones_dieta",
  "empaque",
  "minimo_pedido",
  "comprobacion",
  "exclusiones",
  "aval",
  "restricciones",
  "reposicion",
  "renovacion",
  "pausa",
  "horario_servicio",
  "horario_entrega",
  "horario_acceso",
  "mensaje_tarjeta",
  "complementos",
  "guia",
  "grupo",
]);

/** Cuántos datos lleva la ficha corta (además del nombre, el precio y la descripción). */
const COMPACT_FIELDS = 5;
/** La descripción de la ficha corta: la primera frase, sin pasar de aquí. */
const COMPACT_DESCRIPTION_CHARS = 220;

function firstSentences(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const room = t.slice(0, max);
  const end = Math.max(room.lastIndexOf(". "), room.lastIndexOf("! "), room.lastIndexOf("? "));
  if (end >= max * 0.4) return room.slice(0, end + 1);
  const word = room.lastIndexOf(" ");
  return `${(word > 0 ? room.slice(0, word) : room).trim()}…`;
}

/**
 * Ficha con emojis para acompañar la foto/video del artículo (pie de foto de
 * WhatsApp) — el mismo formato que ya usan otros agentes de venta de autos
 * que el negocio conoce. Se arma con los datos REALES del artículo, nunca
 * inventados; lo que no está capturado simplemente no aparece.
 *
 * Los datos salen en el orden de la sección (marca, modelo, año…), no en el orden en que la base de datos devuelve
 * las claves. Con `compact` va solo lo esencial: nombre, precio, los primeros datos y una frase de descripción;
 * lo demás (políticas, requisitos, documentos) se da cuando el cliente lo pide.
 */
export function renderCatalogCaption(
  item: CatalogItem,
  opts: { compact?: boolean; now?: Date; timeZone?: string } = {}
): string {
  const compact = opts.compact === true;
  const kindMeta = kindMetaOf(item.kind);
  const lines: string[] = [`${kindMeta.emoji} ${kindMeta.singular}: ${item.name}`];

  const money = (cents: number) =>
    (cents / 100).toLocaleString("es-MX", { style: "currency", currency: item.currency || "MXN" });
  const unidad = item.priceCents != null ? catalogPriceUnit(item.attributes) : null;
  const desde = priceModePrefix(catalogPriceMode(item.attributes));
  const oferta = activeOfferCents(item);
  // Con IVA por artículo: " + IVA 16% (total $1,740.00)" sobre el precio vigente (oferta o normal).
  const ivaNote = (baseCents: number) =>
    taxActive(item)
      ? ` + IVA ${taxPctLabel(itemRateBp(item))} (total ${money(totalWithTaxCents(baseCents, item))})`
      : "";
  if (oferta != null && item.priceCents != null) {
    // Oferta: el precio original tachado y el nuevo al lado. El tachado es
    // Unicode para que se vea igual en WhatsApp, Instagram, Messenger y Telegram.
    const off = offerPercentOff(item);
    lines.push(
      `🔥 ¡Oferta! ${strikeText(money(item.priceCents))} ➜ ${desde}${money(oferta)}${unidad ? ` ${unidad}` : ""}${ivaNote(oferta)}${off ? ` (${off}% menos)` : ""}`
    );
  } else {
    const precio = item.priceCents != null ? `${desde}${money(item.priceCents)}` : "a consultar";
    lines.push(`💰 Precio: ${precio}${unidad ? ` ${unidad}` : ""}${item.priceCents != null ? ivaNote(item.priceCents) : ""}`);
  }

  // Cargo inicial opcional (setup): pago único, aparte del precio recurrente.
  const setupCents = item.priceCents != null ? catalogSetupFeeCents(item.attributes) : null;
  if (setupCents != null) {
    lines.push(`🧾 Cargo inicial (pago único): ${money(setupCents)}${ivaNote(setupCents)}`);
    const primer = firstPaymentCents(item);
    if (primer) {
      lines.push(
        `✅ Primer pago (cargo inicial + 1.ª mensualidad): ${money(primer.subtotalCents)}${
          taxActive(item) ? ` + IVA ${taxPctLabel(itemRateBp(item))} (total ${money(primer.totalCents)})` : ""
        }`
      );
    }
  }

  if (item.category && !compact) lines.push(`🏷️ Categoría: ${item.category}`);

  if (item.attributes) {
    const attrs = cleanAttributes(item.attributes as Record<string, string | number | null>);
    const has = (key: string) => {
      const v = attrs[key];
      return v !== null && v !== undefined && v !== "" && key !== PRICE_UNIT_KEY && key !== PRICE_MODE_KEY && key !== SETUP_FEE_KEY;
    };
    // Orden de la sección primero; las claves que no son de ella (campos libres) van al final, como antes.
    const ordered = [
      ...kindMeta.fields.map((f) => f.key).filter(has),
      ...Object.keys(attrs).filter((k) => has(k) && !kindMeta.fields.some((f) => f.key === k)),
    ];
    // Fechas, montos, medidas y listas salen YA formateados («15 de diciembre de 2026», «85 m²», «Sí»); una fecha pasada lo dice.
    const past = pastInfo(item.kind, attrs, { now: opts.now, timeZone: opts.timeZone });
    if (past.itemPast) lines.push("⏳ Esta fecha ya pasó: ya no está vigente");
    let shown = 0;
    for (const key of ordered) {
      // Un campo libre sin metadato NO desaparece: sale con su clave legible.
      const meta = catalogFieldMeta(key, item.kind) ?? { emoji: "▪️", label: humanizeAttrKey(key) };
      if (compact) {
        if (COMPACT_SKIP.has(key)) continue;
        if (shown >= COMPACT_FIELDS) break;
      }
      const shownValue = describeAttribute(item.kind, key, attrs[key], { defaultCurrency: item.currency ?? undefined, past, now: opts.now }).text;
      lines.push(`${meta.emoji} ${meta.label}: ${shownValue}`);
      shown++;
    }
  }

  if (item.stock != null) {
    lines.push(`🎟️ ${item.stock === 1 ? "Cupo" : "Cupos"}: ${item.stock}`);
  }
  // En la ficha corta «Disponible» es ruido (todo lo que se ofrece lo está): solo se avisa cuando NO lo está.
  if (!compact || !item.available) lines.push(item.available ? "✅ Disponible" : "🚫 No disponible");

  const header = lines.join("\n");
  const description = item.description ? (compact ? firstSentences(item.description, COMPACT_DESCRIPTION_CHARS) : item.description) : "";
  return description ? `${header}\n\n${description}` : header;
}

/**
 * Una sola línea por artículo para listar varios a la vez: «• Nombre — $1,199.00 + IVA 16% (total $1,390.84)».
 * Mismos datos reales que la ficha (oferta vigente, unidad de precio, IVA); nunca inventa un precio: sin precio
 * capturado dice «a consultar».
 */
export function renderCatalogPriceLine(item: CatalogItem): string {
  const money = (cents: number) =>
    (cents / 100).toLocaleString("es-MX", { style: "currency", currency: item.currency || "MXN" });
  if (item.priceCents == null) return `• ${item.name} — a consultar`;
  const unidad = catalogPriceUnit(item.attributes);
  const desde = priceModePrefix(catalogPriceMode(item.attributes));
  const base = activeOfferCents(item) ?? item.priceCents;
  const iva = taxActive(item)
    ? ` + IVA ${taxPctLabel(itemRateBp(item))} (total ${money(totalWithTaxCents(base, item))})`
    : "";
  return `• ${item.name} — ${desde}${money(base)}${unidad ? ` ${unidad}` : ""}${iva}`;
}

/**
 * ¿El cliente pide el detalle completo? («más información», «características», «qué incluye», «ficha completa»…)
 * Con eso la ficha sale completa; sin eso, la corta.
 */
export function wantsFullDetails(text: string | null | undefined): boolean {
  const t = (text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  if (!t.trim()) return false;
  return /\b(mas (info|informacion|detalles?|datos)|todos? los (detalles|datos)|detalles?|detallad[oa]|ficha( completa| tecnica)?|caracteristicas?|especificaciones?|que (incluye|trae|viene)|incluye|requisitos|documentos|politica|como funciona|cuentame mas|dime mas|mas a fondo)\b/.test(
    t
  );
}
