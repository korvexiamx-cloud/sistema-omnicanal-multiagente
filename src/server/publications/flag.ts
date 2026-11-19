/**
 * Publicaciones en redes: ¿existe para ESTE negocio?
 *
 * Mismo mecanismo que Mensajería masiva (ADR-001): el código viaja siempre en
 * main; lo que decide si EXISTE es la variable de despliegue `PUBLICACIONES=on`.
 * Apagada (lo normal), la pestaña dice «Pronto», la pantalla es la vista
 * «Próximamente» y la API responde 404.
 *
 * Además, `PUBLICACIONES_ORGS` (IDs de organización separados por coma) la
 * limita a esos negocios: así el operador la prueba en su propia cuenta mientras
 * los clientes de la misma instancia siguen viendo «Próximamente». Vacía =
 * encendida para todos los de la instancia.
 */

const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

function parsePublicacionesFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/** `org_a, org_b` → {org_a, org_b}; admite coma, punto y coma o espacios. */
export function parsePublicacionesOrgs(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

type FlagEnv = { PUBLICACIONES?: string; PUBLICACIONES_ORGS?: string };

/** Parte pura: la regla completa, para probarla sin tocar `process.env`. */
export function publicacionesEnabledIn(env: FlagEnv, organizationId: string | null | undefined): boolean {
  if (!parsePublicacionesFlag(env.PUBLICACIONES)) return false;
  const orgs = parsePublicacionesOrgs(env.PUBLICACIONES_ORGS);
  if (orgs.size === 0) return true;
  return Boolean(organizationId && orgs.has(organizationId));
}

/**
 * Se lee de `process.env` directo, no por `getEnv()` — igual que
 * `agendaEnabled()`: preguntar si una feature existe no puede depender de que
 * TODO el entorno valide. Sin organización (sin sesión) cuenta como apagada.
 */
export function publicacionesEnabledFor(organizationId: string | null | undefined): boolean {
  return publicacionesEnabledIn(
    { PUBLICACIONES: process.env.PUBLICACIONES, PUBLICACIONES_ORGS: process.env.PUBLICACIONES_ORGS },
    organizationId
  );
}

export function publicacionesDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
