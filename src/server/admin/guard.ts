import { notFound, redirect } from "next/navigation";
import { getPlatform } from "@/lib/platform-mode";
import { requireSuperAdmin, UnauthorizedError, type SuperAdminContext } from "@/lib/auth/session";
import { isCurrentUserSuperAdmin } from "@/lib/auth/session";

/**
 * Puerta del panel de administración integrado (`/admin/*`). Una sola regla para páginas y acciones de servidor:
 *  - con la capa de plataforma apagada (`PLATFORM_ADMIN_API=off`) el panel NO existe: 404;
 *  - solo el súper-admin de la instancia (sesión del CRM: `is_super_admin` o `SUPERADMIN_EMAILS`) puede entrar.
 * No hay un segundo login ni un 2FA propio: se usa el de la cuenta (Ajustes → Seguridad).
 */
export async function requirePanelPage(): Promise<void> {
  if (!getPlatform().adminApi) notFound();
  if (!(await isCurrentUserSuperAdmin())) redirect("/comunicacion/bandeja");
}

/** Para acciones de servidor: lanza si el panel está apagado o quien llama no es súper-admin. */
export async function requirePanelAction(): Promise<SuperAdminContext> {
  if (!getPlatform().adminApi) throw new UnauthorizedError("No encontrado");
  return requireSuperAdmin();
}
