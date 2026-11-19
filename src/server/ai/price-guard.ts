/**
 * Validación de precios: todo monto en pesos que el modelo le diga al cliente debe salir de lo que el negocio
 * configuró (catálogo, ofertas, IVA, tarifas de lugares, conocimiento, instrucciones, el monto del trato).
 * Si dice uno que no está en ninguna parte, es un precio inventado y la respuesta no se manda.
 *
 * Son los números más caros de equivocar y el modelo es el peor lugar para confiarlos: el código sí puede
 * comprobarlos. Módulo puro (sin BD): lo usa el pipeline y las pruebas.
 */

/** Convierte «2,800.00», «2.800», «300», «1 500,50» a centavos; null si no parece un monto. */
export function parseMoneyToCents(raw: string): number | null {
  let s = raw.trim().replace(/[\s ]/g, "").replace(/[.,]+$/, "");
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  const sepIdx = Math.max(lastDot, lastComma);
  let decimals = "";
  if (sepIdx >= 0) {
    const tail = s.slice(sepIdx + 1);
    const hasBoth = lastDot >= 0 && lastComma >= 0;
    // Un separador seguido de 1-2 dígitos es decimal; de 3 es de miles («2,800» / «2.800»).
    if (tail.length <= 2 || (hasBoth && tail.length <= 2)) {
      decimals = tail;
      s = s.slice(0, sepIdx);
    }
  }
  const whole = Number(s.replace(/[.,]/g, ""));
  if (!Number.isFinite(whole)) return null;
  const cents = whole * 100 + (decimals ? Number(decimals.padEnd(2, "0")) : 0);
  return Number.isFinite(cents) ? cents : null;
}

const SYMBOL = /\$\s*(\d[\d.,\s]*\d|\d)/g;
const WORD = /(\d[\d.,]*\d|\d)\s*(?:pesos|mxn|usd|dolares|dólares|dls)\b/gi;
/** «5 mil pesos», «dos mil pesos», «veinte mil pesos»: la cifra con «mil» (necesita «pesos/MXN/USD» detrás). */
const NUM_WORDS: Record<string, number> = {
  un: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11,
  doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70,
  ochenta: 80, noventa: 90, cien: 100,
};
const MIL_WORD = new RegExp(
  `\\b(\\d+(?:[.,]\\d+)?|${Object.keys(NUM_WORDS).join("|")})\\s+mil(?:\\s+(?:pesos|mxn|usd|dolares|dólares|dls))\\b`,
  "gi"
);

/** Montos (en centavos) que aparecen en un texto: con «$» delante o seguidos de «pesos/MXN/USD»; «$5 mil» = 5,000. */
export function extractAmountsCents(text: string): number[] {
  const out: number[] = [];
  for (const re of [SYMBOL, WORD]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      let cents = parseMoneyToCents(m[1]!);
      // «$5 mil» / «$50k»: la cifra se escribió abreviada.
      if (cents !== null && re === SYMBOL && /^\s*(mil|k)\b/i.test(text.slice(m.index + m[0].length)) && cents < 100_000) {
        cents *= 1000;
      }
      if (cents !== null && cents > 0) out.push(cents);
    }
  }
  MIL_WORD.lastIndex = 0;
  let w: RegExpExecArray | null;
  while ((w = MIL_WORD.exec(text)) !== null) {
    const raw = w[1]!.toLowerCase();
    const n = NUM_WORDS[raw] ?? Number(raw.replace(",", "."));
    if (Number.isFinite(n) && n > 0) out.push(Math.round(n * 1000 * 100));
  }
  return out;
}

type PriceSource = {
  priceCents?: number | null;
  offerPriceCents?: number | null;
  /** IVA en centésimas de punto (1600 = 16 %); null = sin IVA. */
  taxRateBp?: number | null;
  /** Cargo inicial opcional (pago único), en centavos. */
  setupCents?: number | null;
};

/**
 * Montos que el negocio SÍ definió, en centavos: precio, oferta y total con IVA de cada artículo, tarifas de
 * lugares, y lo que se pase en `extra` (monto del trato, cobros). Además se aceptan los totales simples que
 * salen de ellos: de 2 a 12 piezas del mismo precio y la suma de dos precios.
 */
export function allowedAmountsCents(input: { items: PriceSource[]; extra?: (number | null | undefined)[] }): Set<number> {
  const base = new Set<number>();
  for (const it of input.items) {
    for (const v of [it.priceCents, it.offerPriceCents]) {
      if (typeof v === "number" && v > 0) {
        base.add(v);
        if (it.taxRateBp && it.taxRateBp > 0) base.add(Math.round(v * (1 + it.taxRateBp / 10000)));
      }
    }
  }
  // Cargo inicial (setup): él solo y sumado a la mensualidad (con y sin oferta), con el IVA del artículo sobre la suma.
  for (const it of input.items) {
    const s = it.setupCents;
    if (typeof s !== "number" || s <= 0) continue;
    const rate = it.taxRateBp && it.taxRateBp > 0 ? 1 + it.taxRateBp / 10000 : 1;
    base.add(s);
    base.add(Math.round(s * rate));
    for (const v of [it.priceCents, it.offerPriceCents]) {
      if (typeof v === "number" && v > 0) {
        base.add(v + s);
        base.add(Math.round((v + s) * rate));
      }
    }
  }
  for (const v of input.extra ?? []) if (typeof v === "number" && v > 0) base.add(v);

  const all = new Set(base);
  const list = [...base];
  for (const v of list) for (let k = 2; k <= 12; k++) all.add(v * k);
  if (list.length <= 120) for (let i = 0; i < list.length; i++) for (let j = i; j < list.length; j++) all.add(list[i]! + list[j]!);
  return all;
}

/**
 * Montos del texto que no salen de ninguna fuente: ni de `allowed`, ni escritos tal cual en el texto de
 * respaldo (conocimiento, instrucciones, descripciones del catálogo). Vacío = el mensaje es seguro.
 */
export function ungroundedAmountsCents(text: string, allowed: Set<number>, groundingText = ""): number[] {
  const said = extractAmountsCents(text);
  if (said.length === 0) return [];
  const written = new Set(extractAmountsCents(groundingText));
  // Pagos a meses / mensualidades / abonos: son cuentas derivadas del precio, no precios nuevos. Antes bastaba la
  // palabra «meses» para dejar pasar CUALQUIER cifra; ahora solo se aceptan montos que sean un permitido dividido
  // entre N pagos (o por N).
  const installments = /\b(meses|mensualidad(es)?|quincenas?|semanas|pagos? de|abonos?)\b/i.test(text);
  const isInstallment = (c: number): boolean => {
    for (const a of allowed) {
      if (a <= c) continue;
      for (let n = 2; n <= 60; n++) if (Math.abs(a / n - c) <= 1) return true;
    }
    return false;
  };
  return [...new Set(said)].filter(
    (c) => !allowed.has(c) && !written.has(c) && !(installments && isInstallment(c))
  );
}

/** Lo que se le manda al cliente cuando el modelo dijo un precio que el negocio no definió. */
export const UNGROUNDED_PRICE_TEXT =
  "Prefiero no darte un precio equivocado: el costo exacto te lo confirma una persona del equipo. ¿Me cuentas qué te interesa para pasárselo?";

/**
 * Quita de un texto SOLO las frases que dicen un monto no respaldado (el resto del mensaje —y las fichas que lo
 * acompañan— sí se manda). Antes una sola cifra dudosa tiraba toda la respuesta.
 */
export function stripUngroundedSentences(text: string, ungroundedCents: number[]): string {
  if (ungroundedCents.length === 0) return text;
  const bad = new Set(ungroundedCents);
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s && !extractAmountsCents(s).some((c) => bad.has(c)))
    .join(" ")
    .trim();
}

/**
 * ¿Lo que quedó solo hace preguntas («¿Quieres agendar?»)? Tras quitar la frase con la cifra dudosa, un mensaje así no
 * contesta lo que el cliente preguntó: el pipeline manda en su lugar `UNGROUNDED_PRICE_TEXT`.
 */
export function isOnlyQuestions(text: string): boolean {
  const sentences = text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  return sentences.length > 0 && sentences.every((x) => /[?？]$/.test(x));
}

/**
 * Cifras que el CLIENTE escribió («500000», «50 mil», «200k», «1.2 millones», «1,200,000»), en centavos. Repetir su
 * presupuesto no es inventar un precio: el guardia las acepta aunque no lleven «$».
 */
export function clientAmountsCents(texts: (string | null | undefined)[]): number[] {
  const out: number[] = [];
  const re = /(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(millones|millon|mil|k)?\b/gi;
  for (const raw of texts) {
    if (!raw) continue;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      const unit = (m[2] ?? "").toLowerCase();
      let n: number | null = null;
      if (unit === "millones" || unit === "millon") n = Number(m[1]!.replace(",", ".")) * 1_000_000;
      else if (unit === "mil" || unit === "k") n = Number(m[1]!.replace(",", ".")) * 1_000;
      else {
        // Teléfonos, folios y guías (8+ dígitos corridos) y años no son un presupuesto.
        if (/^\d{8,}$/.test(m[1]!) || /^(19|20)\d{2}$/.test(m[1]!)) continue;
        const cents = parseMoneyToCents(m[1]!);
        n = cents === null ? null : cents / 100;
      }
      if (n !== null && Number.isFinite(n) && n >= 100) out.push(Math.round(n * 100));
    }
  }
  return out;
}

/**
 * Cuentas simples con lo que dijo el cliente: precio − lo que ofrece de enganche («$429,000 con $50,000 de enganche
 * quedan $379,000 por financiar»). Son derivadas del precio del catálogo y de su propia cifra, no precios nuevos.
 */
export function remainingAfterClientAmountsCents(priceCents: number[], clientCents: number[]): number[] {
  const out: number[] = [];
  for (const price of priceCents) for (const c of clientCents) if (c > 0 && c < price) out.push(price - c);
  return out;
}

/** El modelo acepta o confirma una cifra («sí, te lo dejo en…», «queda en…», «acepto…»). */
const ACCEPTANCE =
  /\b(te lo dejo|te lo dejamos|te lo doy|te lo damos|lo dejamos en|lo dejo en|queda en|quedar[ií]a en|quedan en|acepto|aceptamos|trato hecho|de acuerdo|est[aá] bien|s[ií],? (claro|se puede|te lo|queda|por)|con gusto (te lo|lo))\b/i;

/**
 * Cifras que el CLIENTE propuso («¿me lo dejas en $100?») y que el modelo acepta como precio. Repetir su cifra para
 * hablar de ella es normal; ACEPTARLA como precio es comprometer un descuento que el negocio no autorizó, salvo que
 * esa cifra ya sea un precio real (catálogo, oferta, monto del trato) o esté escrita en el conocimiento/instrucciones.
 * `allowedWithoutClient` y `groundingWithoutClient` NO incluyen nada que haya escrito el cliente.
 */
export function acceptedClientAmountsCents(
  text: string,
  clientCents: number[],
  allowedWithoutClient: Set<number>,
  groundingWithoutClient = ""
): number[] {
  if (!ACCEPTANCE.test(text)) return [];
  const said = new Set(extractAmountsCents(text));
  const written = new Set(extractAmountsCents(groundingWithoutClient));
  return [...new Set(clientCents)].filter((c) => said.has(c) && !allowedWithoutClient.has(c) && !written.has(c));
}
