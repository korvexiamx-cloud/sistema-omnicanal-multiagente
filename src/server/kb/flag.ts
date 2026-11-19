/**
 * 019 — Si esta instancia puede conectar fuentes NocoDB al knowledge base.
 *
 * Mismo mecanismo que agenda/catálogo/pagos (ADR-001): el código del
 * conector viaja siempre en main, y lo que decide si EXISTE para el usuario
 * es una variable de despliegue. Subir PDF y agregar una página web NO usan
 * esta bandera — no dependen de un tercero, son parte del núcleo del KB.
 */

const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function parseNocodbFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

export function nocodbEnabled(): boolean {
  return parseNocodbFlag(process.env.NOCODB);
}

/** 404 y no 403 a propósito: si la bandera está apagada, la ruta no existe. */
export function nocodbDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
