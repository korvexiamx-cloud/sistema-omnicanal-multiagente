/**
 * 018 — Si esta instancia tiene catálogo o no.
 *
 * Mismo mecanismo que la agenda (015, ADR-001): el código del módulo viaja
 * siempre en main, y lo que decide si EXISTE para el usuario es una variable
 * de despliegue. Una instancia normal (sin `CATALOGO`) no ve el catálogo por
 * ningún lado: ni pantalla en Ajustes, ni rutas, ni menciones de productos en
 * el prompt del agente.
 *
 * La migración se aplica siempre: una tabla vacía es inerte, y a cambio todas
 * las instancias comparten la misma estructura.
 */

/** Valores que cuentan como "encendida". Cualquier otra cosa, apagada. */
const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function parseCatalogFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/**
 * Se lee de `process.env` directo, no por `getEnv()`, igual que
 * `agendaEnabled()`: preguntar si una feature existe no puede depender de que
 * TODO el entorno valide.
 */
export function catalogEnabled(): boolean {
  return parseCatalogFlag(process.env.CATALOGO);
}

/**
 * Respuesta para una superficie de catálogo apagada. 404 y no 403 a
 * propósito: si el catálogo no está encendido, ese endpoint no existe en
 * esta instancia.
 */
export function catalogDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
