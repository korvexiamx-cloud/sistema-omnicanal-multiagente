/**
 * Estado del servicio de la organización (suspendida / sin plan) guardado ~5 s
 * en memoria: se consulta en CADA petición autenticada y casi nunca cambia. Los
 * cambios hechos desde el panel de administración en este proceso lo invalidan
 * de inmediato; con varias instancias, el desfase máximo es el TTL.
 */
const SERVICE_TTL_MS = 5_000;
type Entry = { at: number; value: unknown };
const cache = new Map<string, Entry>();

export function readServiceStatus<T>(organizationId: string): T | undefined {
  const hit = cache.get(organizationId);
  return hit && Date.now() - hit.at < SERVICE_TTL_MS ? (hit.value as T) : undefined;
}

export function writeServiceStatus(organizationId: string, value: unknown): void {
  cache.set(organizationId, { at: Date.now(), value });
}

/** Olvida el estado guardado (de una organización, o de todas). */
export function invalidateServiceStatus(organizationId?: string): void {
  if (organizationId) cache.delete(organizationId);
  else cache.clear();
}
