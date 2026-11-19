/**
 * Multi-tenant: quién puede crear y administrar organizaciones-cliente.
 *
 * Es una lista de correos por variable de entorno, no un rol en BD: vive a
 * nivel de INSTANCIA (quien opera el servidor), no de organización — un owner
 * de organización jamás debería poder crear otras organizaciones solo por
 * serlo.
 */
export function isSuperAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = process.env.SUPERADMIN_EMAILS;
  if (!list) return false;
  const normalized = email.trim().toLowerCase();
  return list
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}
