/**
 * Caché corta (20 s) de lecturas GET en el cliente, para datos que varias pantallas
 * piden casi idénticos (miembros del equipo, etapas del pipeline, contactos del
 * selector). Deduplica peticiones en vuelo y reutiliza la respuesta unos
 * segundos: cambiar de Bandeja a Tareas a Tickets ya no repite
 * `/api/settings/team` cada vez. Devuelve un `Response` nuevo en cada llamada,
 * así que es un reemplazo directo de `fetch(url)` en lecturas (`res.ok`,
 * `res.json()`). NO es seguridad ni fuente de verdad: el servidor sigue
 * comprobando todo; quien modifica estos datos llama a `invalidateCache`.
 */
type Entry = { at: number; pending: Promise<{ status: number; text: string }> };
const store = new Map<string, Entry>();
const DEFAULT_TTL_MS = 20_000;

export async function cachedGet(url: string, ttlMs = DEFAULT_TTL_MS): Promise<Response> {
  const hit = store.get(url);
  if (hit && Date.now() - hit.at < ttlMs) {
    const r = await hit.pending;
    return new Response(r.text, { status: r.status, headers: { "content-type": "application/json" } });
  }
  const pending = fetch(url).then(async (res) => ({ status: res.status, text: await res.text() }));
  const entry: Entry = { at: Date.now(), pending };
  store.set(url, entry);
  try {
    const r = await pending;
    // Un error no se guarda: el siguiente intento vuelve a pedir.
    if (r.status < 200 || r.status >= 300) store.delete(url);
    return new Response(r.text, { status: r.status, headers: { "content-type": "application/json" } });
  } catch (err) {
    store.delete(url);
    throw err;
  }
}

/** Olvida lo guardado (todo, o lo que empiece con `prefix`): llamar tras modificar esos datos. */
export function invalidateCache(prefix?: string): void {
  for (const k of [...store.keys()]) if (!prefix || k.startsWith(prefix)) store.delete(k);
}
