/** Llamada JSON a la API de Informes: devuelve los datos o el mensaje (y detalle) del error. */
type ApiResult<T> = { ok: true; data: T } | { ok: false; message: string; details: string[] };

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<ApiResult<T>> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "content-type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  }).catch(() => null);
  if (!res) return { ok: false, message: "Sin conexión con el servidor", details: [] };
  const body = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string; details?: string[] } })
    | null;
  if (!res.ok) {
    return { ok: false, message: body?.error?.message ?? "No se pudo completar la acción", details: body?.error?.details ?? [] };
  }
  return { ok: true, data: body as T };
}
