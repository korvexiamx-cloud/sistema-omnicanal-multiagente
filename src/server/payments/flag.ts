/**
 * Pagos (Stripe): ¿esta instancia los tiene encendidos?
 *
 * Mismo mecanismo que agenda (015) y catálogo (018), ADR-001: el código del
 * módulo viaja siempre en main; lo que decide si EXISTE para el usuario es
 * una variable de despliegue. Sin `PAGOS`, no hay pantalla en Ajustes, la
 * ruta del webhook responde 404 y el modelo ni siquiera puede nombrar la
 * acción de mandar un link de cobro.
 */

const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

function parsePagosFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/**
 * Se lee de `process.env` directo, no por `getEnv()` — igual que
 * `agendaEnabled()`: preguntar si una feature existe no puede depender de
 * que TODO el entorno valide.
 */
export function pagosEnabled(): boolean {
  return parsePagosFlag(process.env.PAGOS);
}

export function pagosDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
