/**
 * Un trato creado automáticamente (chat nuevo) NO lleva monto: todavía no es
 * cliente ni se acordó ningún precio. El monto lo captura el dueño (o el
 * agente al acordarlo) cuando exista. Un monto inventado al nacer inflaba los
 * totales del pipeline y los reportes, y llegaba a Meta como valor de
 * conversión.
 */
export const DEFAULT_LEAD_AMOUNT_CENTS: number | null = null;
export const DEFAULT_LEAD_CURRENCY = "MXN";
