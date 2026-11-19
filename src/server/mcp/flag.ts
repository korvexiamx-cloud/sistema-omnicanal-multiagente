/**
 * MCP (Model Context Protocol): ¿esta instancia lo tiene encendido?
 *
 * Mismo mecanismo que agenda, catálogo y pagos (ADR-001): el código viaja
 * siempre en main y lo que decide si EXISTE para el usuario es una variable
 * de despliegue. Sin `MCP`, no hay tarjeta en Ajustes → Automatizaciones, las
 * rutas responden 404 y el modelo ni siquiera puede nombrar la acción
 * `mcp_call`. Es un conector opcional: un servidor MCP caído o lento degrada
 * el turno del agente, nunca lo tumba.
 */

const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function parseMcpFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/** Se lee de `process.env` directo, igual que `agendaEnabled()`. */
export function mcpEnabled(): boolean {
  return parseMcpFlag(process.env.MCP);
}

export function mcpDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
