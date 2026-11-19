/**
 * Presupuesto que el cliente dijo («3 millones», «unos 1.5 millones», «50 k», «$40,000»), sacado por CÓDIGO.
 *
 * Sirve para avisarle cuando lo que se le muestra queda arriba de lo que dijo (casas, autos, viajes, cursos…): antes
 * se le mandaba un auto de $239,000 a quien dijo 50 mil, sin una palabra al respecto. Módulo puro.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Frases que dan el monto como tope o referencia de lo que el cliente quiere gastar. */
const BUDGET_CONTEXT = /\b(presupuesto|unos|unas|aprox\w*|alrededor|hasta|maximo|tengo|cuento con|dispongo|manejo|millones?|mdp|mil|k)\b|\$/;

/** Cantidades en pesos que aparecen en un texto, en el orden en que se dicen. */
export function amountsInText(text: string): number[] {
  const t = norm(text).replace(/,(?=\d{3}\b)/g, "");
  const out: number[] = [];
  // «1.5 millones», «3 millones», «2 mdp», «1.2 m»
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(millones|millon|mdp|mm)\b/g)) out.push(Number(m[1]) * 1_000_000);
  // «50 k», «50k», «50 mil», «120 mil»
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(k|mil)\b/g)) out.push(Number(m[1]) * 1_000);
  // «$40,000», «40000», «$ 250000» (ya sin comas de miles). Sin «$» se piden 5 cifras: «2026» es un año, no un monto.
  for (const m of t.matchAll(/(\$\s*)?(\d{4,9})(?:\.\d+)?\b/g)) {
    if (!m[1] && m[2]!.length < 5) continue;
    const n = Number(m[2]);
    if (!out.includes(n)) out.push(n);
  }
  return out.filter((n) => Number.isFinite(n) && n >= 1_000);
}

/** El presupuesto de un valor de la ficha («3000000», «3 millones», 50000). */
function budgetFromFichaValue(value: unknown): number | null {
  if (typeof value === "number") return value >= 1_000 ? value : null;
  if (typeof value !== "string") return null;
  const found = amountsInText(value);
  return found.length > 0 ? found[found.length - 1]! : null;
}

/** El presupuesto de la Ficha del contacto (la clave que se llame «presupuesto» o «budget»). */
export function budgetFromFicha(ficha: Record<string, unknown> | null | undefined): number | null {
  if (!ficha) return null;
  for (const [key, value] of Object.entries(ficha)) {
    if (/presupuesto|budget/i.test(norm(key))) {
      const n = budgetFromFichaValue(value);
      if (n) return n;
    }
  }
  return null;
}

/**
 * El presupuesto que dijo el cliente en sus mensajes recientes (del más nuevo al más viejo): el primero que se
 * reconozca con una frase de presupuesto («unos 1.5 millones», «tengo 50 mil», «hasta 3 millones»).
 */
/** «50 mil de enganche», «5 mil al mes»: es una parte del pago, no el total que quiere gastar. */
const PARTIAL_PAYMENT = /(enganche|de entrada|mensualidad(es)?|mensual(es)?|al mes|por mes|quincena(l|s)?|semanal(es)?|abono(s)?|a meses)/;

export function budgetFromMessages(textsNewestFirst: string[]): number | null {
  for (const raw of textsNewestFirst) {
    const t = norm(raw);
    if (PARTIAL_PAYMENT.test(t)) continue;
    if (!BUDGET_CONTEXT.test(t)) continue;
    const amounts = amountsInText(raw);
    if (amounts.length > 0) return amounts[amounts.length - 1]!;
  }
  return null;
}

/** Margen: un artículo hasta un 15 % arriba de lo dicho todavía es «alrededor de» lo que quiere; más, se avisa. */
const OVER_BUDGET_MARGIN = 1.15;

/** El monto con la moneda del catálogo del negocio (MXN, USD…); una moneda inválida cae a pesos. */
const money = (cents: number, currency = "MXN") => {
  try {
    return (cents / 100).toLocaleString("es-MX", { style: "currency", currency, maximumFractionDigits: 0 });
  } catch {
    return (cents / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
  }
};

/**
 * Una línea que le dice, con datos, que lo que se le muestra queda arriba de lo que dijo. null si todo cabe.
 * `items`: los artículos de los que habla la respuesta, con su precio vigente en centavos.
 */
export function overBudgetNote(
  budgetPesos: number | null,
  items: { name: string; priceCents: number | null; currency?: string | null }[]
): string | null {
  if (!budgetPesos || budgetPesos <= 0) return null;
  const over = items.filter((i) => i.priceCents != null && i.priceCents / 100 > budgetPesos * OVER_BUDGET_MARGIN);
  if (over.length === 0) return null;
  // El presupuesto que dijo el cliente va en la moneda en que el negocio vende (la del artículo que lo rebasa).
  const currency = over[0]!.currency || "MXN";
  const budget = money(budgetPesos * 100, currency);
  if (over.length === 1) {
    const i = over[0]!;
    return `💡 Ojo: ${i.name} cuesta ${money(i.priceCents!, i.currency || currency)}, arriba de los ${budget} que mencionaste.`;
  }
  return `💡 Ojo: ${over.map((i) => i.name).join(" y ")} quedan arriba de los ${budget} que mencionaste.`;
}
