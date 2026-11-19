/**
 * Rutas que una cuenta BLOQUEADA (sin plan, prueba o pago vencido) sí puede abrir: «Mi plan» para regularizarse y
 * «Soporte» para escribirle al operador. Todo lo demás regresa a /account. Una sola lista para el servidor (layout) y el
 * cliente (respaldo del shell), para que no se desalineen.
 */
const LOCKED_ALLOWED = ["/account", "/soporte"] as const;

export function isLockedAllowedPath(pathname: string): boolean {
  return LOCKED_ALLOWED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
