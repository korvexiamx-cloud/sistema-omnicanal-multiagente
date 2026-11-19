/**
 * Dinero. Vive en `lib/` (no en `server/`) porque el tablero suma sus columnas
 * en el cliente y no puede arrastrar la BD al bundle.
 *
 * Todo en CENTAVOS ENTEROS, también en el cálculo: sumar pesos en coma flotante
 * da totales que el dueño no puede cuadrar contra sus propias tarjetas.
 *
 * La moneda NO está cableada. Cada instancia elige la suya en Ajustes → Marca,
 * y todas las funciones la reciben explícitamente: un default global escondido
 * haría que una instalación fuera de su país sumara mal sin avisar.
 */

/** Monedas ISO-4217 razonables para un CRM de WhatsApp hispanohablante. */
export const CURRENCIES = [
  "MXN",
  "USD",
  "EUR",
  "COP",
  "ARS",
  "CLP",
  "PEN",
  "GTQ",
  "DOP",
  "BRL",
] as const;

export type Currency = (typeof CURRENCIES)[number];

export const DEFAULT_CURRENCY: Currency = "MXN";

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);
}

/**
 * ¿Este monto entra en el total de su columna? Solo suma lo que está en la
 * moneda del negocio: convertir exigiría un tipo de cambio, y un CRM que
 * inventa tipos de cambio miente. Lo que queda fuera se CUENTA aparte para
 * poder decirlo en pantalla, en vez de desaparecerlo.
 */
export function sumable(
  amount: { amountCents: number | null; currency: string | null },
  businessCurrency: string
): boolean {
  if (amount.amountCents === null) return false;
  return (amount.currency ?? businessCurrency) === businessCurrency;
}

/** Dinero para mostrar. Recibe centavos porque es como viaja y como se guarda. */
export function formatMoneyCents(
  cents: number | null | undefined,
  currency: string,
  locale = "es-MX"
): string | null {
  if (cents === null || cents === undefined) return null;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    // Moneda o locale que el runtime no conoce: mejor un número correcto sin
    // símbolo que una pantalla rota.
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

/**
 * Texto libre del dueño → centavos. Acepta "12,500.50", "12500", "$12 500".
 * Devuelve `null` si no hay un número reconocible, para no guardar un 0 que
 * después se lea como "no vale nada".
 */
export function parseMoneyToCents(input: string): number | null {
  const limpio = input.replace(/[^\d.,-]/g, "").trim();
  if (!limpio) return null;
  // El último separador manda como decimal; el resto son de millares.
  const ultimoPunto = limpio.lastIndexOf(".");
  const ultimaComa = limpio.lastIndexOf(",");
  const corte = Math.max(ultimoPunto, ultimaComa);
  let entero = limpio;
  let decimales = "";
  if (corte !== -1 && limpio.length - corte <= 3) {
    entero = limpio.slice(0, corte);
    decimales = limpio.slice(corte + 1);
  }
  const soloDigitos = entero.replace(/[^\d-]/g, "");
  if (!soloDigitos || soloDigitos === "-") return null;
  const cents =
    Number(soloDigitos) * 100 + Number((decimales + "00").slice(0, 2)) *
      (soloDigitos.startsWith("-") ? -1 : 1);
  return Number.isFinite(cents) ? Math.trunc(cents) : null;
}

/**
 * Para encabezados y tarjetas: «$7,500 MXN» — formato mexicano, sin decimales
 * cuando son .00 y con ellos cuando no («$1,250.50 MXN»).
 */
export function formatMoneyCompact(
  cents: number,
  currency: string,
  locale = "es-MX"
): string {
  const decimals = cents % 100 === 0 ? 0 : 2;
  try {
    const n = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(cents / 100);
    return `${n} ${currency}`;
  } catch {
    return `${(cents / 100).toFixed(decimals)} ${currency}`;
  }
}

/** Tope de un precio en centavos: cabe en el `integer` de Postgres (2,147,483,647) con margen. */
export const MAX_PRICE_CENTS = 2_000_000_000;

export type MoneyField = { ok: true; cents: number | null } | { ok: false; message: string };

/**
 * Campo de precio de un formulario → centavos, o un mensaje claro. Vacío = sin
 * precio (`cents: null`); algo que no es un monto, negativo o demasiado grande
 * se RECHAZA (nunca se vuelve `null` en silencio: eso borraba el precio).
 * Acepta «1500», «1,500», «$1,500.50», «1.500,50», «1 500».
 */
export function parseMoneyField(input: string, label = "El monto"): MoneyField {
  const t = input.trim();
  if (t === "") return { ok: true, cents: null };
  if (t.includes("-")) return { ok: false, message: `${label} no puede ser negativo.` };
  const cents = parseMoneyToCents(t);
  if (cents === null || !/\d/.test(t)) return { ok: false, message: `${label} no es un número válido (ejemplo: 1500 o 1,500.50).` };
  if (/[^\d.,\s$]/.test(t)) return { ok: false, message: `${label} solo puede llevar números, coma, punto y «$».` };
  if (cents > MAX_PRICE_CENTS) return { ok: false, message: `${label} es demasiado grande.` };
  return { ok: true, cents };
}
