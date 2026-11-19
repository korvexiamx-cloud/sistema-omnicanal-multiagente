/**
 * Mensajería masiva: ¿esta instancia la tiene encendida?
 *
 * Mismo mecanismo que agenda (015) y pagos, ADR-001: el código del módulo
 * viaja siempre en main; lo que decide si EXISTE para el usuario es una
 * variable de despliegue. Sin `MENSAJERIA_MASIVA`, no hay pantalla en el
 * menú y la ruta de la API responde 404 — el README es explícito en que
 * el operador "no incluye envíos masivos" por defecto (opt-in del operador).
 */

const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

function parseMensajeriaMasivaFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/**
 * Se lee de `process.env` directo, no por `getEnv()` — igual que
 * `agendaEnabled()`/`pagosEnabled()`: preguntar si una feature existe no
 * puede depender de que TODO el entorno valide.
 */
export function mensajeriaMasivaEnabled(): boolean {
  return parseMensajeriaMasivaFlag(process.env.MENSAJERIA_MASIVA);
}

export function mensajeriaMasivaDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
