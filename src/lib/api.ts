import { z } from "zod";
import { isManager } from "@/lib/roles";
import type { CapabilityId, PageId } from "@/lib/permissions";
import { getAccess } from "@/server/roles/service";
import { getPlatform, platformOff404 } from "@/lib/platform-mode";
import {
  OrganizationLockedError,
  OrganizationSuspendedError,
  requireSession,
  requireSuperAdmin,
  UnauthorizedError,
  type SessionContext,
  type SuperAdminContext,
} from "@/lib/auth/session";

/** Respuesta de error estándar de la API interna (contrato api.md). */
export function apiError(
  status: number,
  code: string,
  message: string
): Response {
  return Response.json({ error: { code, message } }, { status });
}

/**
 * Envuelve un route handler autenticado: resuelve la sesión (401 si no hay),
 * captura errores no controlados (500 sin stack) y deja pasar Response.
 */
export function withAuth<Args extends unknown[]>(
  handler: (session: SessionContext, ...args: Args) => Promise<Response>,
  opts: { allowLocked?: boolean; platform?: "support" } = {}
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    // Capa de plataforma apagada (PLATFORM_SUPPORT=off): la ruta no existe en esta instancia.
    if (opts.platform && !getPlatform()[opts.platform]) return platformOff404();
    let session: SessionContext;
    try {
      session = await requireSession(opts);
    } catch (err) {
      if (err instanceof OrganizationLockedError) {
        return apiError(402, "plan_required", "Activa un plan en «Mi plan» para usar esta función");
      }
      if (err instanceof OrganizationSuspendedError) {
        return apiError(
          403,
          "org_suspended",
          err.reason ?? "El servicio de esta organización está suspendido"
        );
      }
      if (err instanceof UnauthorizedError) {
        return apiError(401, "unauthorized", "No autenticado");
      }
      throw err;
    }
    try {
      return await handler(session, ...args);
    } catch (err) {
      console.error("[api] error no controlado:", err);
      return apiError(500, "internal", "Error interno");
    }
  };
}

/**
 * Igual que withAuth pero exige súper-admin de instancia (no membresía).
 * Usarlo solo en `/api/admin/*` — cualquier otra ruta que necesite tenant debe
 * seguir pasando por withAuth + scoped().
 */
export function withSuperAdmin<Args extends unknown[]>(
  handler: (admin: SuperAdminContext, ...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    // PLATFORM_ADMIN_API=off: la API de administración de clientes no existe en esta instancia.
    if (!getPlatform().adminApi) return platformOff404();
    let admin: SuperAdminContext;
    try {
      admin = await requireSuperAdmin();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        return apiError(403, "forbidden", "No autorizado");
      }
      throw err;
    }
    try {
      return await handler(admin, ...args);
    } catch (err) {
      console.error("[api] error no controlado:", err);
      return apiError(500, "internal", "Error interno");
    }
  };
}

/** Parsea el body JSON con un esquema Zod; inválido → Response 422. */
export async function parseBody<T>(
  req: Request,
  schema: z.ZodType<T>
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return {
      ok: false,
      response: apiError(422, "invalid_body", "El body debe ser JSON válido"),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    return {
      ok: false,
      response: apiError(422, "invalid_body", detail),
    };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Igual que withAuth pero solo para propietario o administrador: los agentes
 * (rol "member") solo atienden conversaciones, no configuran nada.
 */
export function withManager<Args extends unknown[]>(
  handler: (session: SessionContext, ...args: Args) => Promise<Response>,
  opts: { allowLocked?: boolean } = {}
): (...args: Args) => Promise<Response> {
  return withAuth(async (session, ...args: Args) => {
    if (!isManager(session.role)) {
      return apiError(403, "forbidden", "Solo el propietario o un administrador puede hacer esto");
    }
    return handler(session, ...args);
  }, opts);
}

/**
 * 024 — Exige una CAPACIDAD (acción) del rol de quien llama. Propietario y
 * administrador tienen todas. La comprobación es SIEMPRE del servidor: ocultar
 * un botón no es seguridad.
 */
export function withCapability<Args extends unknown[]>(
  capability: CapabilityId,
  handler: (session: SessionContext, ...args: Args) => Promise<Response>,
  opts: { allowLocked?: boolean } = {}
): (...args: Args) => Promise<Response> {
  return withAuth(async (session, ...args: Args) => {
    const access = await getAccess(session);
    if (!access.capabilities.has(capability)) {
      return apiError(403, "forbidden", "Tu rol no puede hacer esto");
    }
    return handler(session, ...args);
  }, opts);
}

/**
 * 024 — Exige poder VER una página (lectura). Ver y hacer son permisos
 * distintos: un rol puede ver Pagos sin poder cobrar. Lo oculto tampoco se
 * sirve por API.
 */
export function withPage<Args extends unknown[]>(
  page: PageId,
  handler: (session: SessionContext, ...args: Args) => Promise<Response>,
  opts: { allowLocked?: boolean } = {}
): (...args: Args) => Promise<Response> {
  return withAuth(async (session, ...args: Args) => {
    const access = await getAccess(session);
    if (!access.pages.has(page)) {
      return apiError(403, "forbidden", "Tu rol no tiene acceso a esta sección");
    }
    return handler(session, ...args);
  }, opts);
}

