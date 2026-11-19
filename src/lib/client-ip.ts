/**
 * IP del cliente para limitar tasa (login y /api/bot/*).
 *
 * `x-forwarded-for` lo escribe el cliente: su PRIMER valor es falsificable, así
 * que rotarlo evade cualquier límite por IP. Se confía solo en lo que pone el
 * proxy: `x-real-ip` (Caddy con `header_up X-Real-IP {remote_host}`, o Traefik de
 * Coolify) y, si falta, el ÚLTIMO valor de `x-forwarded-for` (el que agrega el
 * proxy más cercano). Si el origen quedara expuesto sin proxy, cierra su puerto
 * al público (firewall) para que estas cabeceras no se puedan falsificar.
 */
export function clientIp(headers: Headers | null | undefined, fallback = "unknown"): string {
  const real = headers?.get("x-real-ip")?.trim();
  if (real) return real;
  const xff = headers?.get("x-forwarded-for");
  if (xff) {
    const last = xff.split(",").pop()?.trim();
    if (last) return last;
  }
  return fallback;
}
