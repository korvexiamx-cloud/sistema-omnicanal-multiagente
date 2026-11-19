/**
 * Intenciones que el CÓDIGO resuelve sin modelo (módulo puro): «cuánto cuesta el X» y «quiero pagar».
 *
 * Son las dos preguntas más repetidas de un negocio con catálogo. Si el mensaje es corto, de UN solo tema y el
 * sistema tiene el dato exacto (el artículo, el monto del trato), el código contesta; ante la menor duda devuelve
 * null y decide el modelo.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Lo que mezcla otra petición: ahí decide el turno normal. */
const MIXED =
  /\b(agend\w*|cita|reserv\w*|apart\w*|cancel\w*|cambiar|mover|reprogram\w*|descuento|promo\w*|oferta|financ\w*|meses|enganche|mensualidad|credito|infonavit|comparar|diferencia|mejor|barato|incluye|garantia|ubicacion|donde|horario|abren|factura|tengo una duda|duda)\b/;

/**
 * De qué artículo pregunta el precio: el ÚNICO artículo disponible cuyo nombre aparece en el mensaje. null con cero o
 * con varios (ahí decide el modelo) o si el mensaje es largo o mezcla otra cosa.
 */
export function singleItemMentioned<T extends { id: string; name: string; available: boolean }>(
  text: string | null | undefined,
  items: T[]
): T | null {
  if (!text) return null;
  const t = norm(text);
  if (!t || t.length > 80 || MIXED.test(t)) return null;
  // Más de una pregunta en el mismo mensaje: que lo vea el modelo.
  if ((text.match(/[?¿]/g) ?? []).length > 2) return null;
  const hits = items.filter((i) => {
    if (!i.available) return false;
    const name = norm(i.name);
    return name.length >= 3 && ` ${t} `.includes(` ${name} `);
  });
  if (hits.length === 1) return hits[0]!;
  // Se prefiere el nombre más específico si uno contiene a los otros («Revisión» y «Revisión completa»).
  if (hits.length > 1) {
    const sorted = [...hits].sort((a, b) => norm(b.name).length - norm(a.name).length);
    if (sorted.every((h) => norm(sorted[0]!.name).includes(norm(h.name)))) return sorted[0]!;
    return null;
  }
  // Nadie lo dice completo: «la revisión» es «Revisión general», «el alfa» es «Producto Alfa 100». Cuenta si TODAS las
  // palabras con contenido que escribió están en el nombre de UN solo artículo (con «general» a secas hay varios: no).
  const tokens = t.split(" ").filter((w) => w.length >= 3 && !FILLER_WORDS.has(w));
  if (tokens.length === 0) return null;
  const fuzzy = items.filter((i) => {
    if (!i.available) return false;
    const nameTokens = new Set(norm(i.name).split(" "));
    return tokens.every((tok) => nameTokens.has(tok));
  });
  return fuzzy.length === 1 ? fuzzy[0]! : null;
}

/** Palabras que no dicen de qué artículo se habla (preguntar el precio, saludos, artículos). */
const FILLER_WORDS = new Set([
  "cuanto", "cuesta", "cuestan", "precio", "precios", "costo", "costos", "vale", "valen", "sale", "salen", "cobran", "cobra",
  "tarifa", "tarifas", "los", "las", "del", "una", "unos", "unas", "que", "son", "por", "para", "hola", "buenas", "tardes",
  "dias", "noches", "porfa", "favor", "saber", "quiero", "quisiera", "oye", "disculpa", "tiene", "tienen", "hay", "mas", "con",
  "pero", "como", "cual", "cuales", "dime", "dame", "pasame", "mandame", "info", "informacion",
]);

/** «Quiero pagar», «mándame el link», «¿cómo pago?», «ya quiero apartar»: pide el link de cobro. */
const PAY_INTENT = [
  /\b(quiero|quisiera|voy a|ya quiero|listo para|ya voy a|procedo a?|deseo)\b.{0,15}\b(pagar(?:lo|la|los|las)?|pago|apartar(?:lo|la)?|reservar con|abonar)\b/,
  /\b(mandame|mandame|enviame|pasame|dame|compart\w+|manda|envia|pasa)\b.{0,25}\b(link|liga|enlace|ficha de pago)\b/,
  /\b(como|donde|por donde)\b.{0,12}\b(pago|pagar|te pago|le pago)\b/,
  /\b(link|liga|enlace) de pago\b/,
];

export function wantsPaymentLink(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = norm(text);
  if (!t || t.length > 90) return false;
  // Una duda sobre el pago («¿puedo pagar en efectivo?», «¿aceptan tarjeta?») NO es pedir el link.
  if (/\b(aceptan|acepta|puedo pagar en|se puede pagar en|a meses|meses sin|efectivo|transferencia|deposito|tarjeta de|oxxo|spei|factura|descuento)\b/.test(t)) return false;
  if (/\b(cancel\w*|reembols\w*|devolucion|no quiero|ya no)\b/.test(t)) return false;
  // «no voy a pagar», «nunca pago», «no pienso pagar», «no puedo pagar todavía»: es lo contrario de pedir el link.
  if (/\b(no|nunca|jamas|tampoco)\b.{0,14}\b(pagar(?:lo|la|los|las)?|pago|pagare|pagaria|abonar|apartar(?:lo|la)?)\b/.test(t)) return false;
  return PAY_INTENT.some((re) => re.test(t));
}
