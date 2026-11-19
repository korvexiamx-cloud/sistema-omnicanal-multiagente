import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { isSuperAdminEmail } from "@/lib/superadmin";
import { isUserFlaggedSuperAdmin, resolveMembership } from "@/server/auth/on-signup";
import { getOrganizationServiceStatus } from "@/server/admin/clients";
import { readServiceStatus, writeServiceStatus } from "@/server/auth/service-status-cache";

/** Organización sin plan: solo puede ver «Mi plan» y pagar. */
export class OrganizationLockedError extends Error {
  constructor() {
    super("Plan requerido");
    this.name = "OrganizationLockedError";
  }
}

export type SessionContext = {
  userId: string;
  organizationId: string;
  role: string;
  /** Rol configurable asignado (`member.role_id`); null = el de siempre. Evita volver a consultar la membresía al resolver permisos. */
  roleId?: string | null;
};

export class UnauthorizedError extends Error {
  constructor(message = "No autenticado") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * Organización con servicio pausado por el súper-admin de instancia (no
 * pagó). Distinta de UnauthorizedError a propósito: el dueño SÍ tiene
 * credenciales válidas, así que la UI debe mostrarle por qué no puede
 * entrar en vez de mandarlo a un loop de login.
 */
export class OrganizationSuspendedError extends Error {
  reason: string | null;
  constructor(reason: string | null) {
    super("Servicio suspendido");
    this.name = "OrganizationSuspendedError";
    this.reason = reason;
  }
}

/**
 * Sesión + organización activa para route handlers y server components.
 * Lanza UnauthorizedError si no hay sesión u organización, u
 * OrganizationSuspendedError si el súper-admin pausó el servicio de esa
 * organización (falta de pago).
 */
export async function requireSession(
  opts: { allowLocked?: boolean } = {}
): Promise<SessionContext> {
  const { session, membership, service } = await loadAuthContext();
  if (!session) throw new UnauthorizedError();
  // La sesión puede crearse antes de que la membresía exista (registro
  // inicial) — la membresía en BD es la fuente de verdad de org + rol.
  if (!membership) {
    throw new UnauthorizedError("Sesión sin organización activa");
  }
  if (membership.disabledAt) {
    throw new UnauthorizedError("Acceso desactivado por el administrador");
  }
  if (service?.status === "suspended") {
    throw new OrganizationSuspendedError(service.suspendedReason);
  }
  // Sin plan: bloqueado (API incluida) salvo las rutas de «Mi plan».
  // El súper-admin de instancia (el operador) nunca se bloquea.
  if (service?.planLocked && !opts.allowLocked && !isSuperAdminEmail(session.user.email)) {
    throw new OrganizationLockedError();
  }
  return {
    userId: session.user.id,
    organizationId: membership.organizationId,
    role: membership.role,
    roleId: membership.roleId,
  };
}

/**
 * Sesión + membresía + estado del servicio, UNA vez por petición de servidor
 * (`cache` de React: el layout, la página y `requirePage` comparten el
 * resultado en vez de repetir sesión, membresía y plan tres veces). El estado
 * del servicio además se guarda ~5 s en memoria (`server/auth/service-status-cache.ts`; se
 * invalida al suspender, reactivar o cambiar el plan en este proceso).
 */
const loadAuthContext = cache(async () => {
  const hdrs = await headers();
  const load = async () => {
    const session = await getAuth().api.getSession({ headers: hdrs });
    if (!session) return { session: null, membership: null, service: null };
    const membership = await resolveMembership(session.user.id);
    const service = membership ? await getServiceStatusCached(membership.organizationId) : null;
    return { session, membership, service };
  };
  // Un fallo puntual de la BD (reinicio, despliegue, conexión caída) NO es «no hay sesión»: se reintenta una vez y,
  // si persiste, el error sube (pantalla de error) en vez de mandar a /login con una cookie perfectamente válida.
  try {
    return await load();
  } catch {
    await new Promise((r) => setTimeout(r, 300));
    return await load();
  }
});

type ServiceStatusValue = Awaited<ReturnType<typeof getOrganizationServiceStatus>>;

export async function getServiceStatusCached(organizationId: string): Promise<ServiceStatusValue> {
  const hit = readServiceStatus<ServiceStatusValue>(organizationId);
  if (hit !== undefined) return hit;
  const value = await getOrganizationServiceStatus(organizationId);
  writeServiceStatus(organizationId, value);
  return value;
}

/** La sesión de Better Auth de ESTA petición (compartida con `requireSession`: sin consulta repetida). */
export async function getAuthSession() {
  return (await loadAuthContext()).session;
}

/** Igual que requireSession pero devuelve null en vez de lanzar (incluida una organización suspendida). */
export async function getSessionOrNull(
  opts: { allowLocked?: boolean } = {}
): Promise<SessionContext | null> {
  try {
    return await requireSession(opts);
  } catch {
    return null;
  }
}

type SessionResult =
  | { kind: "ok"; session: SessionContext }
  | { kind: "unauthenticated" }
  | { kind: "suspended"; reason: string | null }
  | { kind: "locked" };

/**
 * Como requireSession pero sin lanzar: para el layout raíz de la app, que
 * necesita distinguir "manda a /login" de "muestra pantalla de suspendido".
 */
export async function resolveSessionResult(
  opts: { allowLocked?: boolean } = {}
): Promise<SessionResult> {
  try {
    const session = await requireSession(opts);
    return { kind: "ok", session };
  } catch (err) {
    if (err instanceof OrganizationLockedError) return { kind: "locked" };
    if (err instanceof OrganizationSuspendedError) {
      return { kind: "suspended", reason: err.reason };
    }
    // Solo la falta real de sesión/membresía manda al login; cualquier otro error (BD, red) sube tal cual.
    if (err instanceof UnauthorizedError) return { kind: "unauthenticated" };
    throw err;
  }
}

export type SuperAdminContext = { userId: string; email: string };

/**
 * Llave de servicio OPCIONAL para automatizar `/api/admin/*` desde otro programa (el panel `/admin` usa la sesión): un
 * `Authorization: Bearer <ADMIN_SERVICE_KEY>` válido actúa como el primer
 * correo de `SUPERADMIN_EMAILS` (así la bitácora y el logo del estado de
 * cuenta siguen apuntando a un usuario real). Sin la variable, está apagada.
 */
async function resolveServiceKeyAdmin(
  authorization: string | null
): Promise<SuperAdminContext | null> {
  const key = process.env.ADMIN_SERVICE_KEY;
  if (!key || key.length < 32 || !authorization?.startsWith("Bearer ")) return null;
  const given = Buffer.from(authorization.slice(7).trim());
  const expected = Buffer.from(key);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const actorEmail = (process.env.SUPERADMIN_EMAILS ?? "").split(",")[0]?.trim().toLowerCase();
  if (!actorEmail) return null;
  const [row] = await getDb()
    .select({ id: schema.user.id, email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.email, actorEmail))
    .limit(1);
  return row ? { userId: row.id, email: row.email } : null;
}

/**
 * Súper-admin de la INSTANCIA (no de una organización): quien puede crear y
 * administrar organizaciones-cliente. No requiere membresía — a diferencia de
 * requireSession, un usuario puede validar aquí antes de tener ninguna.
 *
 * Dos mecanismos, cualquiera basta: el flag `user.is_super_admin` (se marca
 * solo en el primer usuario de la instancia, igual que Chatwoot) o el correo
 * en `SUPERADMIN_EMAILS` (para promover a alguien más después).
 */
export async function requireSuperAdmin(): Promise<SuperAdminContext> {
  const hdrs = await headers();
  const serviceAdmin = await resolveServiceKeyAdmin(hdrs.get("authorization"));
  if (serviceAdmin) return serviceAdmin;
  const auth = getAuth();
  const session = await auth.api.getSession({ headers: hdrs });
  if (!session) throw new UnauthorizedError("No autorizado");
  const isSuperAdmin =
    isSuperAdminEmail(session.user.email) ||
    (await isUserFlaggedSuperAdmin(session.user.id));
  if (!isSuperAdmin) throw new UnauthorizedError("No autorizado");
  return { userId: session.user.id, email: session.user.email };
}

/** true si el usuario de la sesión actual es súper-admin de la instancia. */
export async function isCurrentUserSuperAdmin(): Promise<boolean> {
  const auth = getAuth();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return false;
  if (isSuperAdminEmail(session.user.email)) return true;
  return isUserFlaggedSuperAdmin(session.user.id);
}
