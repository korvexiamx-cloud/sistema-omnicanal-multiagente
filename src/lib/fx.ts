/**
 * Tipo de cambio USD→MXN para mostrar el equivalente en pesos de los consumos
 * (la API de IA y Meta cobran en dólares). Es una referencia FIJA ($20 por dólar,
 * decisión de negocio); no consulta ningún servicio ni variable de entorno.
 */
const USD_MXN_RATE = 20;

export function usdMxnRate(): number {
  return USD_MXN_RATE;
}

const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const mxnFmt = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });

/** "$0.02 USD" */
export const fmtUsd = (n: number) => `${usdFmt.format(n)} USD`;
/** "≈ $0.37 MXN" a partir de dólares y el tipo de cambio. */
export const fmtMxn = (usd: number, rate: number) => `≈ ${mxnFmt.format(usd * rate)} MXN`;
