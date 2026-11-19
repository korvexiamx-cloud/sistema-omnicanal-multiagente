/**
 * «Precio» / «¿cuánto cuesta?» sin decir de qué: si la respuesta no trae ficha ni pregunta (el aviso «te muestro opciones»
 * se recorta y a veces solo queda «los costos dependen…»), el cliente se queda sin saber qué hacer. Se agrega UNA pregunta
 * corta para que diga de qué. Solo en español (en inglés decide el modelo). Sin vocabulario de ningún giro.
 */
export const PRICE_CLARIFY_TEXT = "¿De qué servicio o artículo quieres saber el precio? Dime el nombre y te lo paso.";

/**
 * Catálogo CHICO (2 a 4 artículos disponibles): preguntar «¿de qué?» es una vuelta de más, porque el cliente no tiene
 * por qué saber cómo se llaman. Se listan todos con su precio y se pregunta cuál le interesa. Con un catálogo grande
 * (decenas de servicios) una lista sería ruido: ahí sigue la pregunta de siempre. Sin vocabulario de ningún giro.
 */
/** Varias opciones a la vez (con o sin foto): tope de líneas en la lista y pregunta con que cierra. */
export const MAX_OPTION_LINES = 8;
export const OPTION_LIST_ASK = "¿De cuál quieres más información? Te paso el detalle completo.";

export const PRICE_LIST_MIN = 2;
export const PRICE_LIST_MAX = 4;
export const PRICE_LIST_INTRO = "Estas son nuestras opciones:";
export const PRICE_LIST_ASK = "¿Cuál se acomoda mejor a lo que necesitas? Cuéntame y te oriento.";

export function shouldListPrices(availableItems: number): boolean {
  return availableItems >= PRICE_LIST_MIN && availableItems <= PRICE_LIST_MAX;
}

const ENGLISH_PRICE = /\b(?:how\s+much|prices?)\b/i;
const SPANISH_PRICE = /\b(?:precios?|cu[aá]nto|cuesta|cuestan|costos?|tarifas?)\b/i;

export function needsPriceClarification(input: {
  priceAsked: boolean;
  hasCard: boolean;
  hasFiles: boolean;
  replyText: string;
  customerText: string;
  hasCatalog: boolean;
}): boolean {
  if (!input.priceAsked || !input.hasCatalog || input.hasCard || input.hasFiles) return false;
  if (/[¿?]/.test(input.replyText)) return false;
  if (ENGLISH_PRICE.test(input.customerText) && !SPANISH_PRICE.test(input.customerText)) return false;
  return true;
}
