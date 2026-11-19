/**
 * ¿El cliente está preguntando cuánto cuesta algo? Regla pura (sin modelo): cuando es así el agente manda SIEMPRE la
 * ficha completa del artículo con su foto o video, no solo el precio. Es una red amplia a propósito — un falso positivo
 * solo repite una ficha; un falso negativo deja al cliente con un precio pelón, que es lo que no vende.
 */
const PRICE_PATTERNS: RegExp[] = [
  /\bprecios?\b/,
  /\bcost(?:o|os|ar|aria|aran|ara)\b/,
  /\bcuest(?:a|an)\b/,
  /\btarifas?\b/,
  /\bmensualidad(?:es)?\b/,
  /\bcotiz\w*/,
  /\ba\s+como\s+(?:sale|esta|estan|los|las|el|la)\b/,
  /\bcuanto\s+(?:es|son|sale|salen|vale|valen|cobran|cobras|cobra|cuesta|cuestan|seria|serian|me\s+(?:sale|cuesta|costaria|cobran|cobras)|le\s+cobran|pago|pagar|tengo\s+que\s+pagar|hay\s+que\s+pagar|debo\s+pagar|por|de|en\s+total)\b/,
  /\bcuanto\b.*\b(?:cuesta|cuestan|vale|valen|cobran|cobras|sale|salen)\b/,
  /\bvalor\s+(?:de|del|de\s+la|de\s+los|de\s+las)\b/,
  /\bque\s+valor\s+(?:tiene|tienen)\b/,
  /\ben\s+cuanto\s+(?:me\s+)?(?:lo|la|los|las)\s+(?:dejan|dejas|dejaria|dan|das|venden|vendes)\b/,
  /\bhow\s+much\b/,
  /\bprice(?:s)?\b/,
  /\bcost(?:s)?\b/,
];

function strip(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * «Presupuesto» es ambiguo: «me das un presupuesto» PIDE precio, pero «mi presupuesto es de 50 mil» / «tengo un
 * presupuesto de…» es el dinero DEL CLIENTE, y no hay que contestarle con la ficha de precio.
 */
function asksForQuote(t: string): boolean {
  if (!/\bpresupuestos?\b/.test(t)) return false;
  if (/\b(mi|tengo|tenemos|cuento con|contamos con|mi maximo|nuestro)\s+(un\s+)?presupuesto\b/.test(t)) return false;
  if (/\bpresupuesto\s+(es|seria|maximo|limite|disponible|de\s+\$?\s*\d|de\s+hasta|aproximado|ronda)\b/.test(t)) return false;
  return true;
}

/**
 * Negociar NO es preguntar cuánto cuesta: «si no me bajas el precio me voy», «¿me hacen precio?», «¿me das un mejor
 * precio?», «precio especial». La palabra «precio» ahí no pide la ficha (antes se volvía a mandar la del artículo, o la de
 * uno cualquiera). Si además pregunta «¿cuánto cuesta…?», eso sí se detecta.
 */
const NEGOTIATION =
  /\b(?:me\s+)?(?:baja(?:s|n|r|ras)?|rebaja(?:s|n|r)?|hace(?:s|n)?|da(?:s|n)?|dejan|dejas|consigues|consiguen)\s+(?:el\s+|un\s+)?(?:mejor\s+)?precio\b|\b(?:un\s+)?mejor\s+precio\b|\bprecio\s+(?:de\s+)?(?:mayoreo|amigo|especial|final)\b/g;

export function asksForPrice(text: string | null | undefined): boolean {
  const t = strip(text ?? "")
    .replace(NEGOTIATION, " ")
    .trim();
  if (!t) return false;
  return PRICE_PATTERNS.some((re) => re.test(t)) || asksForQuote(t);
}
